CREATE TABLE IF NOT EXISTS delivery_settings (
 channel ENUM('email','sms') PRIMARY KEY,
 configuration JSON NOT NULL,
 encrypted_secret TEXT,
 revision INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;
