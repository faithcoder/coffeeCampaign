CREATE TABLE IF NOT EXISTS payout_batches (
  id CHAR(36) PRIMARY KEY, partner_id CHAR(36) NOT NULL, state ENUM('reserved','approved','paid','cancelled') NOT NULL DEFAULT 'reserved', external_reference VARCHAR(255), method VARCHAR(120), paid_at DATETIME(3), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(partner_id) REFERENCES partners(id)
) ENGINE=InnoDB;
