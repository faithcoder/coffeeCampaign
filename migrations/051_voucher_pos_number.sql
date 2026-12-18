ALTER TABLE vouchers ADD COLUMN pos_number INT UNSIGNED NOT NULL AUTO_INCREMENT, ADD UNIQUE KEY uq_voucher_pos_number (pos_number)
