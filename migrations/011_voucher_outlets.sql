CREATE TABLE IF NOT EXISTS voucher_outlets (
  voucher_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, PRIMARY KEY(voucher_id,outlet_id), FOREIGN KEY(voucher_id) REFERENCES vouchers(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
