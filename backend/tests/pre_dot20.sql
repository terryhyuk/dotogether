-- Synthetic predecessor based on the backend models before DOT-20.
CREATE TABLE users (
    id serial PRIMARY KEY,
    email varchar(255) NOT NULL UNIQUE,
    password_hash varchar(255) NOT NULL,
    name varchar(100) NOT NULL,
    department varchar(100)
);
CREATE TABLE projects (
    id serial PRIMARY KEY,
    leader_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title varchar(200) NOT NULL,
    description text,
    start_date date,
    due_date date
);
CREATE TABLE collaboration_requests (
    id serial PRIMARY KEY,
    project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invited_at timestamptz NOT NULL DEFAULT now(),
    status varchar(20) NOT NULL,
    role varchar(20) NOT NULL
);
CREATE TABLE deadline_extensions (
    id serial PRIMARY KEY,
    project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status varchar(20) NOT NULL,
    requested_due_date date,
    reason text
);
INSERT INTO users (email, password_hash, name, department)
VALUES ('legacy@example.test', 'synthetic-placeholder', 'Legacy', 'Dev');
INSERT INTO projects (leader_id, title) VALUES (1, 'Synthetic legacy project');
