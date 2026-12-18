CREATE TABLE IF NOT EXISTS campaign_outlets (
  campaign_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL, PRIMARY KEY(campaign_id,outlet_id), FOREIGN KEY(campaign_id) REFERENCES campaigns(id), FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
