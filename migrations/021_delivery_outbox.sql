CREATE TABLE IF NOT EXISTS delivery_outbox (
  id CHAR(36) PRIMARY KEY, delivery_key VARCHAR(128) NOT NULL UNIQUE, kind ENUM('email','sms','upmind') NOT NULL, payload JSON NOT NULL, state ENUM('pending','leased','delivered','failed') NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0, next_run DATETIME(3) NOT NULL, lease_token CHAR(36), lease_until DATETIME(3), last_error VARCHAR(255), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX(state,next_run)
) ENGINE=InnoDB;
