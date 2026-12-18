CREATE TABLE IF NOT EXISTS invoice_requests (
  id CHAR(36) PRIMARY KEY, invoice_number VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE, signed_email VARCHAR(254) NOT NULL, email_key VARCHAR(254) NOT NULL, phone_unverified VARCHAR(20) NOT NULL, customer_name VARCHAR(120) NOT NULL, state ENUM('pending_review','issued','rejected') NOT NULL DEFAULT 'pending_review', reason VARCHAR(255), eligibility ENUM('upstream_attested','local_verified','review') NOT NULL DEFAULT 'upstream_attested', created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
