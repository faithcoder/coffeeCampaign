CREATE TABLE IF NOT EXISTS settlement_adjustments (
 id CHAR(36) PRIMARY KEY,
 redemption_id CHAR(36) NOT NULL,
 delta_poisha BIGINT NOT NULL,
 reason VARCHAR(255) NOT NULL,
 actor_id CHAR(36) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(redemption_id) REFERENCES payout_items(redemption_id),
 FOREIGN KEY(actor_id) REFERENCES users(id),
 CHECK(delta_poisha<>0)
) ENGINE=InnoDB;
