CREATE TABLE IF NOT EXISTS payout_items (
  redemption_id CHAR(36) PRIMARY KEY, batch_id CHAR(36) NOT NULL, amount_poisha BIGINT UNSIGNED NOT NULL, FOREIGN KEY(redemption_id) REFERENCES redemptions(id), FOREIGN KEY(batch_id) REFERENCES payout_batches(id)
) ENGINE=InnoDB;
