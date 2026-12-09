-- Migration: DOT-20
-- Description: Update database schema to match the approved ERD.
-- Target database: PostgreSQL
-- Apply only to the schema before DOT-20.

BEGIN;

-- 1. Update users table
ALTER TABLE users
ADD COLUMN position VARCHAR(20);

-- Assign a default position to existing users
UPDATE users
SET position = 'employee'
WHERE position IS NULL;

ALTER TABLE users
ALTER COLUMN position SET NOT NULL;

ALTER TABLE users
ALTER COLUMN department SET NOT NULL;

ALTER TABLE users
ADD CONSTRAINT users_position_check
CHECK (position IN ('employee', 'manager'));

-- 2. Update projects table
ALTER TABLE projects
ADD COLUMN is_completed BOOLEAN NOT NULL DEFAULT FALSE;

-- 3. Create notifications table
CREATE TABLE notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    project_id INTEGER,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    type VARCHAR(50) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    info TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

COMMIT;