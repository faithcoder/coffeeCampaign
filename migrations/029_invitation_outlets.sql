CREATE TABLE IF NOT EXISTS invitation_outlets (
 invitation_id CHAR(36) NOT NULL, outlet_id CHAR(36) NOT NULL,
 PRIMARY KEY(invitation_id,outlet_id), FOREIGN KEY(invitation_id) REFERENCES partner_invitations(id),
 FOREIGN KEY(outlet_id) REFERENCES outlets(id)
) ENGINE=InnoDB;
