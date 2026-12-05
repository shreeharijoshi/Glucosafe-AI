-- Apply once to the existing MySQL database to allow fractional readings.
ALTER TABLE readings MODIFY COLUMN reading DOUBLE NULL;
