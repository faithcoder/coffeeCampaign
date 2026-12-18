CREATE TABLE IF NOT EXISTS settlement_entries (
  id CHAR(36) PRIMARY KEY, redemption_id CHAR(36) NOT NULL UNIQUE, payable_poisha BIGINT UNSIGNED NOT NULL, receipt_approved BOOLEAN NOT NULL DEFAULT FALSE, FOREIGN KEY(redemption_id) REFERENCES redemptions(id)
) ENGINE=InnoDB;
