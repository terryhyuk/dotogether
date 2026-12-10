"""Initialize the dedicated empty production database from the current models."""
import argparse
import re
import sys

from sqlalchemy import CheckConstraint, inspect
from sqlalchemy.exc import SQLAlchemyError

from app import models
from app.database import engine
from app.settings import production


def _check_expression(expression):
    # PostgreSQL expands IN into ANY(ARRAY[...]) and prints implicit text casts.
    expression = re.sub(r"::(?:character varying|text)(?:\[\])?", "", expression)
    expression = re.sub(r"\b(\w+)\s+IN\s*\(([^()]*)\)", r"\1 = ANY(ARRAY[\2])", expression)
    # Ignore formatting outside string literals, keeping literal contents and case.
    parts = re.split(r"('(?:''|[^'])*')", expression)
    return "".join(
        part if index % 2 else re.sub(r"[\s()]", "", re.sub(r'"([a-z_]+)"', r"\1", part)).lower()
        for index, part in enumerate(parts)
    )


def _verify_schema(connection, inspector, tables):
    schema = "public"
    for table in tables:
        name = table.name

        def require(condition, attribute):
            if not condition:
                raise RuntimeError(f"Unexpected {attribute} on public.{name}.")

        actual = {column["name"]: column for column in inspector.get_columns(name, schema=schema)}
        require(set(actual) == set(table.columns.keys()), "columns")
        for column in table.columns:
            reflected = actual[column.name]
            require(
                reflected["type"].compile(dialect=connection.dialect)
                == column.type.compile(dialect=connection.dialect)
                and reflected["nullable"] == column.nullable,
                f"type or nullability for {column.name}",
            )
            default = reflected["default"]
            if table.autoincrement_column is column:
                sequence, default = connection.exec_driver_sql(
                    """
                    SELECT pg_get_serial_sequence(%s, %s), pg_get_expr(def.adbin, def.adrelid)
                    FROM pg_attribute AS attr
                    LEFT JOIN pg_attrdef AS def
                      ON def.adrelid = attr.attrelid AND def.adnum = attr.attnum
                    WHERE attr.attrelid = %s::regclass AND attr.attname = %s
                    """,
                    (f"public.{name}", column.name, f"public.{name}", column.name),
                ).one()
                sequence_name = f"{name}_{column.name}_seq"
                require(
                    sequence == f"public.{sequence_name}"
                    and default in {
                        f"nextval('{sequence_name}'::regclass)",
                        f"nextval('public.{sequence_name}'::regclass)",
                    },
                    f"sequence default for {column.name}",
                )
            elif column.server_default is None:
                require(default is None, f"default for {column.name}")
            else:
                expected = str(column.server_default.arg.compile(dialect=connection.dialect))
                require(default == expected, f"default for {column.name}")

        primary_key = inspector.get_pk_constraint(name, schema=schema)
        require(primary_key["constrained_columns"] == list(table.primary_key.columns.keys()), "primary key")

        indexes = inspector.get_indexes(name, schema=schema)
        predicates = {
            index.name: str(predicate.compile(dialect=connection.dialect)) if predicate is not None else None
            for index in table.indexes
            for predicate in [index.dialect_options["postgresql"]["where"]]
        }
        require(
            {(index["name"], tuple(index["column_names"]), index["unique"]) for index in indexes}
            == {(index.name, tuple(index.columns.keys()), index.unique) for index in table.indexes}
            and all(
                not index.get("expressions")
                and not index.get("include_columns")
                and not index.get("duplicates_constraint")
                and not index.get("column_sorting")
                and index.get("dialect_options", {}).get("postgresql_using", "btree") == "btree"
                and index.get("dialect_options", {}).get("postgresql_where") == predicates[index["name"]]
                for index in indexes
            )
            and not inspector.get_unique_constraints(name, schema=schema),
            "indexes or unique constraints",
        )

        foreign_keys = inspector.get_foreign_keys(name, schema=schema)
        require(
            {
                (
                    tuple(key["constrained_columns"]), key["referred_schema"] or schema,
                    key["referred_table"], tuple(key["referred_columns"]), key["options"].get("ondelete"),
                )
                for key in foreign_keys
            } == {
                (
                    tuple(key.column_keys), schema, key.referred_table.name,
                    tuple(element.column.name for element in key.elements), key.ondelete,
                )
                for key in table.foreign_key_constraints
            },
            "foreign keys",
        )

        checks = inspector.get_check_constraints(name, schema=schema)
        require(
            {(check["name"], _check_expression(check["sqltext"])) for check in checks}
            == {
                (check.name, _check_expression(str(check.sqltext)))
                for check in table.constraints if isinstance(check, CheckConstraint)
            },
            "check constraints",
        )


def initialize_schema(connection):
    identity = connection.exec_driver_sql(
        "SELECT current_database(), session_user, current_user, current_schema()"
    ).one()
    if tuple(identity) != ("dotogether", "dotogether_user", "dotogether_user", "public"):
        raise RuntimeError("Unexpected database, role, or default schema. Initialization stopped.")

    connection.exec_driver_sql("SET LOCAL search_path TO public")
    # Serialize concurrent bootstrap runs before inspecting or creating tables.
    connection.exec_driver_sql("SELECT pg_advisory_xact_lock(180020)")
    unexpected_schema = connection.exec_driver_sql(
        """
        SELECT EXISTS (
            SELECT 1 FROM pg_catalog.pg_namespace
            WHERE nspname NOT IN ('public', 'pg_catalog', 'information_schema', 'pg_toast')
              AND nspname !~ '^pg_(temp|toast_temp)_[0-9]+$'
        )
        """
    ).scalar_one()
    if unexpected_schema:
        raise RuntimeError("Unexpected non-system schema. Initialization stopped.")

    inspector = inspect(connection)
    tables = models.Base.metadata.sorted_tables
    expected = {table.name for table in tables}
    existing = set(inspector.get_table_names(schema="public"))
    other_relations = (
        inspector.get_view_names(schema="public")
        or inspector.get_materialized_view_names(schema="public")
        or inspector.get_foreign_table_names(schema="public")
    )
    sequences = set(inspector.get_sequence_names(schema="public"))
    expected_sequences = {
        f"{table.name}_{table.autoincrement_column.name}_seq"
        for table in tables if table.autoincrement_column is not None
    }
    if other_relations or (existing and (existing != expected or sequences != expected_sequences)):
        raise RuntimeError("Unexpected or partial schema. Initialization stopped.")
    if not existing:
        if sequences:
            raise RuntimeError("Unexpected sequences in the empty schema. Initialization stopped.")
        models.Base.metadata.create_all(connection)
        inspector.clear_cache()

    _verify_schema(connection, inspector, tables)
    return not existing


def _initialize_database():
    with engine.begin() as connection:
        encrypted = connection.exec_driver_sql(
            "SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()"
        ).scalar_one_or_none()
        if not encrypted:
            raise RuntimeError("Database initialization requires an SSL connection.")
        return initialize_schema(connection)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-host", required=True, help="Approved PostgreSQL endpoint hostname")
    parser.add_argument("--expected-port", type=int, required=True, help="Approved PostgreSQL endpoint port")
    args = parser.parse_args()
    if not production:
        raise RuntimeError("Database initialization requires APP_ENV=production.")
    if (engine.url.host, engine.url.port) != (args.expected_host, args.expected_port):
        raise RuntimeError("DATABASE_URL does not match the approved hostname and port.")
    created = _initialize_database()
    print("DoTogether schema initialized." if created else "DoTogether schema already verified.")


if __name__ == "__main__":
    try:
        main()
    except SQLAlchemyError:
        sys.exit("Database initialization failed. Check connection and schema settings.")
    except RuntimeError as error:
        sys.exit(str(error))
