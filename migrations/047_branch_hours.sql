ALTER TABLE outlets ADD COLUMN opens_at TIME NULL, ADD COLUMN closes_at TIME NULL, ADD CHECK((opens_at IS NULL)=(closes_at IS NULL));
