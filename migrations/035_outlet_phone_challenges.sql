CREATE TABLE IF NOT EXISTS outlet_phone_challenges (
 id CHAR(36) PRIMARY KEY, outlet_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL,
 phone VARCHAR(20) NOT NULL, contact_version INT UNSIGNED NOT NULL, digest CHAR(64) NOT NULL,
 attempts INT NOT NULL DEFAULT 0, expires_at DATETIME(3) NOT NULL, consumed_at DATETIME(3),
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(outlet_id) REFERENCES outlets(id), FOREIGN KEY(user_id) REFERENCES users(id), INDEX(outlet_id,created_at)
) ENGINE=InnoDB;
