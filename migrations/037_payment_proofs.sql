CREATE TABLE IF NOT EXISTS payment_proofs (
 batch_id CHAR(36) PRIMARY KEY,
 transfer_date DATE NOT NULL,
 method VARCHAR(120) NOT NULL,
 external_reference VARCHAR(255) NOT NULL,
 filename VARCHAR(64) NOT NULL UNIQUE,
 recorded_by CHAR(36) NOT NULL,
 UNIQUE (method,external_reference),
 FOREIGN KEY(batch_id) REFERENCES payout_batches(id),
 FOREIGN KEY(recorded_by) REFERENCES users(id)
) ENGINE=InnoDB;
