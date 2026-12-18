CREATE TABLE IF NOT EXISTS memberships (
  user_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, PRIMARY KEY(user_id,outlet_id), FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
