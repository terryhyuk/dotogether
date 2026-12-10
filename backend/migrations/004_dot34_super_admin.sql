BEGIN;

ALTER TABLE users ADD COLUMN is_super_admin BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX uq_users_super_admin ON users (is_super_admin) WHERE is_super_admin;

CREATE TABLE admin_deletion_audit (
    id SERIAL PRIMARY KEY,
    actor_user_id INTEGER NOT NULL,
    impact JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

COMMIT;
