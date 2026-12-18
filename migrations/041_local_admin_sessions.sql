ALTER TABLE sessions MODIFY COLUMN auth_channel ENUM('email','phone','local_admin') NOT NULL DEFAULT 'email';
