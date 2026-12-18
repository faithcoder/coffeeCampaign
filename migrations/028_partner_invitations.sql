CREATE TABLE IF NOT EXISTS partner_invitations (
 id CHAR(36) PRIMARY KEY, email VARCHAR(254) NOT NULL, name VARCHAR(120) NOT NULL,
 token_hash CHAR(64) NOT NULL UNIQUE, state ENUM('pending','accepted','revoked') NOT NULL DEFAULT 'pending',
 expires_at DATETIME(3) NOT NULL, accepted_by CHAR(36), created_by CHAR(36) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(accepted_by) REFERENCES users(id), FOREIGN KEY(created_by) REFERENCES users(id), INDEX(email,state)
) ENGINE=InnoDB;
