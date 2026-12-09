BEGIN;

CREATE TABLE IF NOT EXISTS project_preferences (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    color VARCHAR(7) NOT NULL,
    PRIMARY KEY (user_id, project_id),
    CONSTRAINT project_preferences_color_check CHECK (color ~ '^#[0-9A-F]{6}$')
);

COMMIT;
