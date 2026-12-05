-- Apply once to an existing MySQL database. Existing readings have no timestamp.
ALTER TABLE readings ADD COLUMN recorded_at DATETIME(6) NULL;
