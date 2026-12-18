CREATE TABLE IF NOT EXISTS receipts (
  id CHAR(36) PRIMARY KEY, redemption_id CHAR(36) NOT NULL, filename VARCHAR(100) NOT NULL UNIQUE, status ENUM('submitted','approved','disputed') NOT NULL DEFAULT 'submitted', review_reason VARCHAR(500), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(redemption_id) REFERENCES redemptions(id), INDEX(redemption_id,status)
) ENGINE=InnoDB;
