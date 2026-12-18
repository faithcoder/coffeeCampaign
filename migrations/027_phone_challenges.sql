CREATE TABLE IF NOT EXISTS phone_challenges (
 id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, phone VARCHAR(20) NOT NULL,
 digest CHAR(64) NOT NULL, attempts INT NOT NULL DEFAULT 0, expires_at DATETIME(3) NOT NULL,
 consumed_at DATETIME(3), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(user_id) REFERENCES users(id), INDEX(user_id,created_at)
) ENGINE=InnoDB;
