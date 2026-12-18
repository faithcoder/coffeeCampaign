ALTER TABLE otp_challenges ADD COLUMN channel ENUM('email','phone') NOT NULL DEFAULT 'email';
