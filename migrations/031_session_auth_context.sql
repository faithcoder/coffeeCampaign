ALTER TABLE sessions ADD COLUMN auth_channel ENUM('email','phone') NOT NULL DEFAULT 'email', ADD COLUMN authenticated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
