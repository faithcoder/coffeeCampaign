ALTER TABLE invoice_requests
  ADD COLUMN upmind_customer_id VARCHAR(128) NULL,
  ADD COLUMN paid_usd_cents BIGINT UNSIGNED NULL,
  ADD COLUMN payment_fingerprint CHAR(64) NULL,
  ADD COLUMN upmind_callback_target CHAR(64) NULL,
  ADD INDEX invoice_upmind_customer (upmind_customer_id);
