ALTER TABLE otp_challenges ADD COLUMN invitation_id CHAR(36) NULL, ADD CONSTRAINT otp_invitation_fk FOREIGN KEY(invitation_id) REFERENCES partner_invitations(id);
