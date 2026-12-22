-- MySQL baseline at 7a8437fafa0f427817d2f43f8953323774812d9c. Empty database only.
-- Schema and migration metadata only. No customer or payment records.
SET NAMES utf8mb4;
CREATE TABLE schema_migrations (name VARCHAR(255) PRIMARY KEY, checksum CHAR(64) NOT NULL, applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)) ENGINE=InnoDB;
-- 001_foundation.sql
CREATE TABLE IF NOT EXISTS fixture_records (
  kind VARCHAR(32) NOT NULL,
  id VARCHAR(64) NOT NULL,
  payload JSON NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (kind, id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('001_foundation.sql','8d8461add117c102d0c5d465e6bd45eca6138ff8c77006c7815380ecb77e9171');
-- 002_users.sql
CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY, email VARCHAR(254) NOT NULL UNIQUE, name VARCHAR(120) NOT NULL, role ENUM('customer','partner','admin') NOT NULL DEFAULT 'customer', created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('002_users.sql','495a4701f0aca583af640e1a82769a865cd100256fdb438fba24bcc63395b9d8');
-- 003_contacts.sql
CREATE TABLE IF NOT EXISTS contacts (
  id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, kind ENUM('email','phone') NOT NULL, value VARCHAR(254) NOT NULL, verified_at DATETIME(3) NOT NULL, UNIQUE(kind,value), FOREIGN KEY(user_id) REFERENCES users(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('003_contacts.sql','8017db27d0528b56a4cde94c146c33856bdd4353004f6cea6211e7267f982e6a');
-- 004_partners.sql
CREATE TABLE IF NOT EXISTS partners (
  id CHAR(36) PRIMARY KEY, name VARCHAR(120) NOT NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('004_partners.sql','1fc4e3c10df2955a78442e54816f67e838be09bac6f82ab7cb6a91b891bd4464');
-- 005_outlets.sql
CREATE TABLE IF NOT EXISTS outlets (
  id CHAR(36) PRIMARY KEY, partner_id CHAR(36) NOT NULL, code VARCHAR(64) NOT NULL UNIQUE, name VARCHAR(120) NOT NULL, address VARCHAR(500) NOT NULL, phone VARCHAR(20), phone_verified BOOLEAN NOT NULL DEFAULT FALSE, pin_hash VARCHAR(255), active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE(id,partner_id), FOREIGN KEY(partner_id) REFERENCES partners(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('005_outlets.sql','c888f0641e28c71041469fe67f94cbb8068dea43de10410d5c6e7a9aa6115379');
-- 006_memberships.sql
CREATE TABLE IF NOT EXISTS memberships (
  user_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, PRIMARY KEY(user_id,outlet_id), FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('006_memberships.sql','eb40ac80cf50895c013bdb213cedf43dc9b3ba8e4b8f05177c1cddbe3f40bbfb');
-- 007_campaigns.sql
CREATE TABLE IF NOT EXISTS campaigns (
  id CHAR(36) PRIMARY KEY, name VARCHAR(120) NOT NULL, offer VARCHAR(255) NOT NULL, terms TEXT NOT NULL, terms_version VARCHAR(64) NOT NULL, face_poisha BIGINT UNSIGNED NOT NULL, validity_days INT UNSIGNED NOT NULL DEFAULT 30, state ENUM('draft','scheduled','active','paused','ended') NOT NULL DEFAULT 'draft', starts_at DATETIME(3) NOT NULL, ends_at DATETIME(3) NOT NULL, auto_slot TINYINT UNIQUE, CHECK(auto_slot IS NULL OR auto_slot=1), CHECK(face_poisha>0), CHECK(validity_days>0), CHECK(ends_at>starts_at), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('007_campaigns.sql','e85a5da0699ad3ca12783c67be470b67a5541f79303fbd60c5763b361a9094a8');
-- 008_campaign_outlets.sql
CREATE TABLE IF NOT EXISTS campaign_outlets (
  campaign_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, PRIMARY KEY(campaign_id,outlet_id), FOREIGN KEY(campaign_id) REFERENCES campaigns(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('008_campaign_outlets.sql','9960ba3720265e3ae9fdd6f8927f81ccdcead26f964fc38c055fc41d4527a674');
-- 009_invoice_requests.sql
CREATE TABLE IF NOT EXISTS invoice_requests (
  id CHAR(36) PRIMARY KEY, invoice_number VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE, signed_email VARCHAR(254) NOT NULL, email_key VARCHAR(254) NOT NULL, phone_unverified VARCHAR(20) NOT NULL, customer_name VARCHAR(120) NOT NULL, state ENUM('pending_review','issued','rejected') NOT NULL DEFAULT 'pending_review', reason VARCHAR(255), eligibility ENUM('upstream_attested','local_verified','review') NOT NULL DEFAULT 'upstream_attested', created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('009_invoice_requests.sql','b72451c2d3a63181932c103878ac746c2c251cfe13d1f7079a3c9cd961e037fa');
-- 010_vouchers.sql
CREATE TABLE IF NOT EXISTS vouchers (
  id CHAR(36) PRIMARY KEY, request_id CHAR(36) NOT NULL UNIQUE, user_id CHAR(36) NOT NULL, campaign_id CHAR(36) NOT NULL, code VARCHAR(64) NOT NULL UNIQUE, offer VARCHAR(255) NOT NULL, terms TEXT NOT NULL, terms_version VARCHAR(64) NOT NULL, face_poisha BIGINT UNSIGNED NOT NULL, expires_at DATETIME(3) NOT NULL, state ENUM('available','redeemed') NOT NULL DEFAULT 'available', created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(request_id) REFERENCES invoice_requests(id), FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(campaign_id) REFERENCES campaigns(id), INDEX(user_id,state), CHECK(face_poisha>0)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('010_vouchers.sql','4dd6089006795cf43c3714976accd49efbf172c2af594ac646821c45488f60d0');
-- 011_voucher_outlets.sql
CREATE TABLE IF NOT EXISTS voucher_outlets (
  voucher_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, PRIMARY KEY(voucher_id,outlet_id), FOREIGN KEY(voucher_id) REFERENCES vouchers(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('011_voucher_outlets.sql','3d76b8f5c89dcb33c08a6084b273db2ca9388298618283bb63317201a8c7832c');
-- 012_otp_challenges.sql
CREATE TABLE IF NOT EXISTS otp_challenges (
  id CHAR(36) PRIMARY KEY, email VARCHAR(254) NOT NULL, digest CHAR(64) NOT NULL, expires_at DATETIME(3) NOT NULL, attempts INT NOT NULL DEFAULT 0, consumed_at DATETIME(3), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX(email,created_at)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('012_otp_challenges.sql','c9ae3673e932abd9db965a79d448645350fb38ed4edcaee5715d1f6964b29941');
-- 013_sessions.sql
CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) PRIMARY KEY, user_id CHAR(36) NOT NULL, csrf_token CHAR(64) NOT NULL, expires_at DATETIME(3) NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id), INDEX(expires_at)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('013_sessions.sql','cd7da1fb45a27d93541e2ab394c62f91e4e23049af5463386888973029742551');
-- 014_rate_limits.sql
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket CHAR(64) PRIMARY KEY, hits INT UNSIGNED NOT NULL, resets_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('014_rate_limits.sql','22420156369f7d992ea09dc1db6070567c0080cd32cde893bedd92bd749e3c94');
-- 015_redemption_intents.sql
CREATE TABLE IF NOT EXISTS redemption_intents (
  id CHAR(36) PRIMARY KEY, voucher_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, bill_poisha BIGINT UNSIGNED NOT NULL, terms_version VARCHAR(64) NOT NULL, acknowledgement TEXT NOT NULL, expires_at DATETIME(3) NOT NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(voucher_id) REFERENCES vouchers(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id), FOREIGN KEY(user_id) REFERENCES users(id), CHECK(bill_poisha>0)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('015_redemption_intents.sql','8ac5f248f798cf215eea7ee95faf90f1f455361699c0077458535470da8f7465');
-- 016_redemptions.sql
CREATE TABLE IF NOT EXISTS redemptions (
  id CHAR(36) PRIMARY KEY, reference VARCHAR(64) NOT NULL UNIQUE, voucher_id CHAR(36) NOT NULL UNIQUE, intent_id CHAR(36) NOT NULL UNIQUE, outlet_id CHAR(36) NOT NULL, partner_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, idempotency_key VARCHAR(128) NOT NULL UNIQUE, bill_poisha BIGINT UNSIGNED NOT NULL, discount_poisha BIGINT UNSIGNED NOT NULL, due_poisha BIGINT UNSIGNED NOT NULL, forfeited_poisha BIGINT UNSIGNED NOT NULL, invoice_policy_flag BOOLEAN NOT NULL DEFAULT TRUE, refund_sync ENUM('pending','synced','failed') NOT NULL DEFAULT 'pending', created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(voucher_id) REFERENCES vouchers(id), FOREIGN KEY(intent_id) REFERENCES redemption_intents(id), FOREIGN KEY(outlet_id,partner_id) REFERENCES outlets(id,partner_id), FOREIGN KEY(user_id) REFERENCES users(id), CHECK(bill_poisha=discount_poisha+due_poisha), INDEX(partner_id,created_at)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('016_redemptions.sql','f2c82254244da856d7d71a83f2de9811eaa2ada17471c36d89de13b3538af2a8');
-- 017_receipts.sql
CREATE TABLE IF NOT EXISTS receipts (
  id CHAR(36) PRIMARY KEY, redemption_id CHAR(36) NOT NULL, filename VARCHAR(100) NOT NULL UNIQUE, status ENUM('submitted','approved','disputed') NOT NULL DEFAULT 'submitted', review_reason VARCHAR(500), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(redemption_id) REFERENCES redemptions(id), INDEX(redemption_id,status)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('017_receipts.sql','0156ccae1c6dcc6405b4c4b20782fa9ff2cf0f0428a504d3bb62c69c36446f2d');
-- 018_settlement_entries.sql
CREATE TABLE IF NOT EXISTS settlement_entries (
  id CHAR(36) PRIMARY KEY, redemption_id CHAR(36) NOT NULL UNIQUE, payable_poisha BIGINT UNSIGNED NOT NULL, receipt_approved BOOLEAN NOT NULL DEFAULT FALSE, FOREIGN KEY(redemption_id) REFERENCES redemptions(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('018_settlement_entries.sql','c17132e2b4b8d6902dc300c1326c6b078540fa1224aa13162216c05ab3044590');
-- 019_payout_batches.sql
CREATE TABLE IF NOT EXISTS payout_batches (
  id CHAR(36) PRIMARY KEY, partner_id CHAR(36) NOT NULL, state ENUM('reserved','approved','paid','cancelled') NOT NULL DEFAULT 'reserved', external_reference VARCHAR(255), method VARCHAR(120), paid_at DATETIME(3), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(partner_id) REFERENCES partners(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('019_payout_batches.sql','67e6d5b45e1117c640fc67140d45c5be4554d3b37118bf745e7ae071b00f6727');
-- 020_payout_items.sql
CREATE TABLE IF NOT EXISTS payout_items (
  redemption_id CHAR(36) PRIMARY KEY, batch_id CHAR(36) NOT NULL, amount_poisha BIGINT UNSIGNED NOT NULL, FOREIGN KEY(redemption_id) REFERENCES redemptions(id), FOREIGN KEY(batch_id) REFERENCES payout_batches(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('020_payout_items.sql','4c389fe50d128938211304ff5eb7d235db34f64844f7b2c75df3cf50ead4bf2e');
-- 021_delivery_outbox.sql
CREATE TABLE IF NOT EXISTS delivery_outbox (
  id CHAR(36) PRIMARY KEY, delivery_key VARCHAR(128) NOT NULL UNIQUE, kind ENUM('email','sms','upmind') NOT NULL, payload JSON NOT NULL, state ENUM('pending','leased','delivered','failed') NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0, next_run DATETIME(3) NOT NULL, lease_token CHAR(36), lease_until DATETIME(3), last_error VARCHAR(255), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX(state,next_run)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('021_delivery_outbox.sql','def83b3cf44b0dd454e70396b64098eed29675ce73601c7aac1c4681b8b16815');
-- 022_audit_events.sql
CREATE TABLE IF NOT EXISTS audit_events (
  id CHAR(36) PRIMARY KEY, actor_id CHAR(36), action VARCHAR(120) NOT NULL, entity_id VARCHAR(128) NOT NULL, detail JSON NOT NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(actor_id) REFERENCES users(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('022_audit_events.sql','eb6244a14083e4734b8310b73ccf66c97bed0d28064ac9515b429363162172d4');
-- 023_message_inbox.sql
CREATE TABLE IF NOT EXISTS message_inbox (
  delivery_key VARCHAR(128) PRIMARY KEY, kind VARCHAR(32) NOT NULL, payload JSON NOT NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('023_message_inbox.sql','e2ad144eb8b2e67a60bf71ea5f35dc5a5a120837777a36dd63740b5510718adf');
-- 024_fake_upmind_events.sql
CREATE TABLE IF NOT EXISTS fake_upmind_events (
  reference VARCHAR(64) PRIMARY KEY, payload JSON NOT NULL, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('024_fake_upmind_events.sql','249b7296eb2b796a9095e0db64ce4b9660f41c527ebd4eb66bceede28f517bb1');
-- 025_admin_mfa.sql
CREATE TABLE IF NOT EXISTS admin_mfa (user_id CHAR(36) PRIMARY KEY, secret_encrypted TEXT NOT NULL, last_step BIGINT NOT NULL DEFAULT 0, FOREIGN KEY(user_id) REFERENCES users(id)) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('025_admin_mfa.sql','7cc6e6977910248ae1d4a17e2506cba76758f6a819c455544a268968b606329c');
-- 026_login_context.sql
ALTER TABLE otp_challenges ADD COLUMN channel ENUM('email','phone') NOT NULL DEFAULT 'email';
INSERT INTO schema_migrations (name, checksum) VALUES ('026_login_context.sql','4f1563ba90ab92614ffcaa0ee479e57fe9410fc952edbdf28fa889244377216b');
-- 027_phone_challenges.sql
CREATE TABLE IF NOT EXISTS phone_challenges (
 id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, phone VARCHAR(20) NOT NULL,
 digest CHAR(64) NOT NULL, attempts INT NOT NULL DEFAULT 0, expires_at DATETIME(3) NOT NULL,
 consumed_at DATETIME(3), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(user_id) REFERENCES users(id), INDEX(user_id,created_at)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('027_phone_challenges.sql','d203c62f914514725b209b5557531b351691ae8157e359bb26e362b4def8ff24');
-- 028_partner_invitations.sql
CREATE TABLE IF NOT EXISTS partner_invitations (
 id CHAR(36) PRIMARY KEY, email VARCHAR(254) NOT NULL, name VARCHAR(120) NOT NULL,
 token_hash CHAR(64) NOT NULL UNIQUE, state ENUM('pending','accepted','revoked') NOT NULL DEFAULT 'pending',
 expires_at DATETIME(3) NOT NULL, accepted_by CHAR(36), created_by CHAR(36) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(accepted_by) REFERENCES users(id), FOREIGN KEY(created_by) REFERENCES users(id), INDEX(email,state)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('028_partner_invitations.sql','ab62401a891067fd8e3fa72bebdf4c9c65b3b6c9f2e9704094097f8fe56f7aa1');
-- 029_invitation_outlets.sql
CREATE TABLE IF NOT EXISTS invitation_outlets (
 invitation_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL,
 PRIMARY KEY(invitation_id,outlet_id), FOREIGN KEY(invitation_id) REFERENCES partner_invitations(id),
 FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('029_invitation_outlets.sql','43bf8e61a4dc86a143689629163b36a1ae95004928478c04abe56976604920a0');
-- 030_otp_invitation.sql
ALTER TABLE otp_challenges ADD COLUMN invitation_id CHAR(36) NULL, ADD CONSTRAINT otp_invitation_fk FOREIGN KEY(invitation_id) REFERENCES partner_invitations(id);
INSERT INTO schema_migrations (name, checksum) VALUES ('030_otp_invitation.sql','a13b6a942519154a9b4ae86bdd2c01b11127e584ce78f28728d354492c6dac54');
-- 031_session_auth_context.sql
ALTER TABLE sessions ADD COLUMN auth_channel ENUM('email','phone') NOT NULL DEFAULT 'email', ADD COLUMN authenticated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
INSERT INTO schema_migrations (name, checksum) VALUES ('031_session_auth_context.sql','c6e3a5ad976077401ffa6fd4d5024ea51b421458bab9849736d5c278f7c2526f');
-- 032_invalidate_legacy_sessions.sql
-- Empty schema has no legacy sessions to invalidate.
INSERT INTO schema_migrations (name, checksum) VALUES ('032_invalidate_legacy_sessions.sql','1cdb75c8b3b0edee2f017aa1c34b9d2fb4dbb6dd7f5177fab2b988c262c2fc38');
-- 033_campaign_revision.sql
ALTER TABLE campaigns ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 1, ADD COLUMN updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
INSERT INTO schema_migrations (name, checksum) VALUES ('033_campaign_revision.sql','05f9c34cc0894663c974bef94eb8ecc24722957e484beeb1938489f2fbd04f67');
-- 034_outlet_management.sql
ALTER TABLE outlets ADD COLUMN latitude DECIMAL(9,6) NULL, ADD COLUMN longitude DECIMAL(9,6) NULL, ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 1, ADD COLUMN contact_version INT UNSIGNED NOT NULL DEFAULT 0, ADD CONSTRAINT outlet_coordinates_valid CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180));
INSERT INTO schema_migrations (name, checksum) VALUES ('034_outlet_management.sql','8f0752d19585653a30ec29745d6dd600c9b83c9b6af2aaa5b9c5fa1b6410ad50');
-- 035_outlet_phone_challenges.sql
CREATE TABLE IF NOT EXISTS outlet_phone_challenges (
 id CHAR(36) PRIMARY KEY, outlet_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL,
 phone VARCHAR(20) NOT NULL, contact_version INT UNSIGNED NOT NULL, digest CHAR(64) NOT NULL,
 attempts INT NOT NULL DEFAULT 0, expires_at DATETIME(3) NOT NULL, consumed_at DATETIME(3),
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(outlet_id) REFERENCES outlets(id), FOREIGN KEY(user_id) REFERENCES users(id), INDEX(outlet_id,created_at)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('035_outlet_phone_challenges.sql','89d35609567465b22502486131171d274f53592da2f6410dbb6035434f230bad');
-- 036_delivery_attempts.sql
CREATE TABLE IF NOT EXISTS delivery_attempts (
  token CHAR(36) PRIMARY KEY,
  job_id CHAR(36) NOT NULL,
  attempt_no TINYINT UNSIGNED NOT NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3),
  outcome ENUM('leased','delivered','retry','failed','expired') NOT NULL DEFAULT 'leased',
  http_status SMALLINT UNSIGNED,
  retry_at DATETIME(3),
  FOREIGN KEY(job_id) REFERENCES delivery_outbox(id),
  INDEX(job_id,started_at)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('036_delivery_attempts.sql','681fdd68fbf705bb8e18b10e3786ae33e0601da149addea0a647b50e91e9abda');
-- 037_payment_proofs.sql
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
INSERT INTO schema_migrations (name, checksum) VALUES ('037_payment_proofs.sql','a65bea8b92001a38a5ca1953b0035447c0de25bd48235ef3bf9362f676c31edf');
-- 038_settlement_adjustments.sql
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
INSERT INTO schema_migrations (name, checksum) VALUES ('038_settlement_adjustments.sql','3138bb0edaa8aa045e44c8c5393276d0c576829bd4a513e7fa758f24905b0f6d');
-- 039_delivery_settings.sql
CREATE TABLE IF NOT EXISTS delivery_settings (
 channel ENUM('email','sms') PRIMARY KEY,
 configuration JSON NOT NULL,
 encrypted_secret TEXT,
 revision INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('039_delivery_settings.sql','37b81bc08ebbc71d5ea12e8e2b5297e2e5e59ec2042c1091351682efb3132dab');
-- 040_delivery_templates.sql
CREATE TABLE IF NOT EXISTS delivery_templates (
 name VARCHAR(48) PRIMARY KEY,
 body VARCHAR(1000) NOT NULL,
 revision INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('040_delivery_templates.sql','585900b2ab9ce55809f44135502533776a22bd0ecbf961f1401df555c93f134d');
-- 041_local_admin_sessions.sql
ALTER TABLE sessions MODIFY COLUMN auth_channel ENUM('email','phone','local_admin') NOT NULL DEFAULT 'email';
INSERT INTO schema_migrations (name, checksum) VALUES ('041_local_admin_sessions.sql','1d04cd1394efacdbd06244a0399a2773f3d158398102eeb02e7000207e867bc7');
-- 042_voucher_control.sql
ALTER TABLE vouchers MODIFY COLUMN state ENUM('available','redeemed','revoked','expired') NOT NULL DEFAULT 'available', ADD COLUMN source ENUM('upmind','manual') NOT NULL DEFAULT 'upmind', ADD INDEX voucher_created(created_at,id);
INSERT INTO schema_migrations (name, checksum) VALUES ('042_voucher_control.sql','e2bd5fc272cbc0d6665ea91d0bfaa33848f53cc268945da60167fdc552a11e6b');
-- 043_delivery_timestamp.sql
ALTER TABLE delivery_outbox ADD COLUMN queued_at DATETIME(3) NULL, ADD INDEX inbox_created(queued_at,id);
INSERT INTO schema_migrations (name, checksum) VALUES ('043_delivery_timestamp.sql','21fc37e3a6c19aa5c71b67597280e54e835b7f369e859aadba5b3abc17fc46be');
-- 044_receipt_decisions.sql
ALTER TABLE receipts MODIFY COLUMN status ENUM('submitted','approved','disputed','rejected','resubmission_required') NOT NULL DEFAULT 'submitted';
INSERT INTO schema_migrations (name, checksum) VALUES ('044_receipt_decisions.sql','a14a8513a1a638b2f532fa93d714e810b33859cec7f0800c7cb8038e6a5d0874');
-- 045_campaign_offer.sql
ALTER TABLE campaigns ADD COLUMN description VARCHAR(1000) NOT NULL DEFAULT '', ADD COLUMN minimum_usd_cents INT UNSIGNED NOT NULL DEFAULT 1500, ADD COLUMN percent_bps SMALLINT UNSIGNED NULL, ADD COLUMN banner_file VARCHAR(60) NULL, ADD CHECK(percent_bps BETWEEN 1 AND 10000);
INSERT INTO schema_migrations (name, checksum) VALUES ('045_campaign_offer.sql','9d9a3ab2054a51322ec8a292cdda2e5b2c023bdac33ae2c42eb35b575652ede0');
-- 046_voucher_offer.sql
ALTER TABLE vouchers ADD COLUMN percent_bps SMALLINT UNSIGNED NULL, ADD COLUMN minimum_usd_cents INT UNSIGNED NOT NULL DEFAULT 1500, ADD CHECK(percent_bps BETWEEN 1 AND 10000);
INSERT INTO schema_migrations (name, checksum) VALUES ('046_voucher_offer.sql','b0e991fe264857fdb64342c24ac90e0f3b8eb0fc5238daa09615ceff5a59d044');
-- 047_branch_hours.sql
ALTER TABLE outlets ADD COLUMN opens_at TIME NULL, ADD COLUMN closes_at TIME NULL, ADD CHECK((opens_at IS NULL)=(closes_at IS NULL));
INSERT INTO schema_migrations (name, checksum) VALUES ('047_branch_hours.sql','474f670ae4ecfab14fb3d9f7e7531ad7d7f2ab20baf268c891b6d70dddeeae5c');
-- 048_business_access.sql
ALTER TABLE memberships ADD COLUMN manages_business BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO schema_migrations (name, checksum) VALUES ('048_business_access.sql','787f3c78714a0efcd2608346a1fafe8130054abe6d598f57582b503fc730db52');
-- 049_coffee_shops.sql
CREATE TABLE IF NOT EXISTS shops (
 id CHAR(36) PRIMARY KEY,
 name VARCHAR(120) NOT NULL,
 sms_number VARCHAR(16) CHARACTER SET ascii NOT NULL,
 active BOOLEAN NOT NULL DEFAULT TRUE,
 INDEX coffee_shop_listing(active,name,id)
) ENGINE=InnoDB;
INSERT INTO schema_migrations (name, checksum) VALUES ('049_coffee_shops.sql','9c8b74fbbcefee11bd84d07011af427330f1a7ab807d24c911bb2b6494a0995c');
-- 050_coffee_codes.sql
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
INSERT INTO schema_migrations (name, checksum) VALUES ('050_coffee_codes.sql','a490d39c175c3c3687c18a51db1dd64fc33903d255d6ac1493e518b9854ed721');
-- 051_voucher_pos_number.sql
ALTER TABLE vouchers ADD COLUMN pos_number INT UNSIGNED NOT NULL AUTO_INCREMENT, ADD UNIQUE KEY uq_voucher_pos_number (pos_number);
INSERT INTO schema_migrations (name, checksum) VALUES ('051_voucher_pos_number.sql','5c3428278932ecbe460f0a661d9db09880cc3888b2bc1095ff36c4e210aeda37');
-- 052_partners_directory.sql
ALTER TABLE partners
 ADD COLUMN admin_name VARCHAR(120) NOT NULL DEFAULT '',
 ADD COLUMN admin_email VARCHAR(254) NOT NULL DEFAULT '',
 ADD COLUMN admin_phone VARCHAR(24) NOT NULL DEFAULT '',
 ADD COLUMN archived BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO schema_migrations (name, checksum) VALUES ('052_partners_directory.sql','6e3860e4b85de8a1c42a2d5692cb99a3bfe028f2c4a0f1eb15674150ce48ea76');
-- 053_outlets_directory.sql
ALTER TABLE outlets
 ADD COLUMN admin_name VARCHAR(120) NOT NULL DEFAULT '',
 ADD COLUMN admin_email VARCHAR(254) NOT NULL DEFAULT '',
 ADD COLUMN admin_phone VARCHAR(24) NOT NULL DEFAULT '',
 ADD COLUMN archived BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO schema_migrations (name, checksum) VALUES ('053_outlets_directory.sql','8f515937f2895a3e4ee62118ef216b01b223b4c9eda211acc37ba60e6134adb4');
-- 054_invitation_manager.sql
ALTER TABLE partner_invitations ADD COLUMN manages_business BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO schema_migrations (name, checksum) VALUES ('054_invitation_manager.sql','24601ee7a1eece3752d40bcf22b8042298dbd48046968378344318835566eb3e');
