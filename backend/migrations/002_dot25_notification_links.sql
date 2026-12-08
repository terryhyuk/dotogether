BEGIN;

ALTER TABLE notifications
    ADD COLUMN collaboration_request_id INTEGER REFERENCES collaboration_requests(id) ON DELETE SET NULL,
    ADD COLUMN deadline_extension_id INTEGER REFERENCES deadline_extensions(id) ON DELETE SET NULL,
    ADD COLUMN event_data JSONB,
    ADD CONSTRAINT notifications_one_request_check
        CHECK (collaboration_request_id IS NULL OR deadline_extension_id IS NULL);

COMMIT;
