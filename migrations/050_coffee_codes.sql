CREATE TABLE IF NOT EXISTS codes (
 code CHAR(12) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 name VARCHAR(120) NOT NULL,
 status ENUM('unused','used') NOT NULL DEFAULT 'unused',
 shop_id CHAR(36) NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 redeemed_at DATETIME(3) NULL,
 FOREIGN KEY(shop_id) REFERENCES shops(id),
 CHECK ((status='unused' AND shop_id IS NULL AND redeemed_at IS NULL) OR
        (status='used' AND shop_id IS NOT NULL AND redeemed_at IS NOT NULL))
) ENGINE=InnoDB;
