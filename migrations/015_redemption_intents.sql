CREATE TABLE IF NOT EXISTS redemption_intents (
  id CHAR(36) PRIMARY KEY, voucher_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, bill_poisha BIGINT UNSIGNED NOT NULL, terms_version VARCHAR(64) NOT NULL, acknowledgement TEXT NOT NULL, expires_at DATETIME(3) NOT NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(voucher_id) REFERENCES vouchers(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id), FOREIGN KEY(user_id) REFERENCES users(id), CHECK(bill_poisha>0)
) ENGINE=InnoDB;
