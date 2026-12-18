ALTER TABLE receipts MODIFY COLUMN status ENUM('submitted','approved','disputed','rejected','resubmission_required') NOT NULL DEFAULT 'submitted';
