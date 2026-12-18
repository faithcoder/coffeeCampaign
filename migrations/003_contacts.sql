CREATE TABLE IF NOT EXISTS contacts (
  id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, kind ENUM('email','phone') NOT NULL, value VARCHAR(254) NOT NULL, verified_at DATETIME(3) NOT NULL, UNIQUE(kind,value), FOREIGN KEY(user_id) REFERENCES users(id)
) ENGINE=InnoDB;
