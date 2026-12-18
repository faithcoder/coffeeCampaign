CREATE TABLE IF NOT EXISTS delivery_attempts (
  token CHAR(36) PRIMARY KEY,
  job_id CHAR(36) NOT NULL,
  attempt_no TINYINT UNSIGNED NOT NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3),
  outcome ENUM('leased','delivered','retry','failed','expired') NOT NULL DEFAULT 'leased',
  http_status SMALLINT UNSIGNED,
  retry_at DATETIME(3),
  FOREIGN KEY(job_id) REFERENCES delivery_outbox(id),
  INDEX(job_id,started_at)
) ENGINE=InnoDB;
