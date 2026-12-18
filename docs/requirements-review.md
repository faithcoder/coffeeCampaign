# Coffee & Food campaign acceptance review

16 December 2026 · Test environment · Live disabled

This review follows the attached 17-section development request. [Operations](operations.md) covers setup and rollback. [Progress](progress.md) records implementation and test evidence.

| Request | Local implementation | Open acceptance items |
| --- | --- | --- |
| 1. Campaigns | Multiple campaigns, description, featured image after save, branches, state, dates in Dhaka, validity, terms, one Upmind slot, fixed BDT or percentage capped at face value | Confirm percentage rounding and payment policy. Higher USD thresholds require manual review. |
| 2. Eligibility | Signed v1 requests, duplicate prevention, approval queue and immutable issued terms | Upmind must attest payment above USD 15 and conversion policy, own voucher-ready email once, and replay approved requests. |
| 3. Roles | Admin, customer and scoped partner sessions. Vouchers supports manual Test grants, expiry and revocation. Customers supports name correction. | Confirm support policy for account collisions and changes to verified identifiers. |
| 4. Login | Email and verified-phone OTP, expiry, resend limits, session controls, admin MFA and local-only demo shortcut | Real provider delivery and ingress checks. |
| 5. Partners | Admin assigns manager rights per membership. Managers rename the business and create inactive branches. Assigned members manage hours, coordinates, contact, PIN and QR. | Confirm who should receive manager rights. Hours are informational. |
| 6–7. Redemption | QR or manual selection, nearby suggestions, final bill, stored acknowledgement and timestamp, PIN or partner approval, atomic single-use settlement, invoice flag, Test webhook | Physical-device and cashier trials, SMS disclosure approval and real refund enforcement. |
| 8. Receipts | Camera/file upload, deep link, private images, pending, submitted, approved, disputed, rejected and resubmission states. Only approval releases the hold. | Agree on retention and appeals for rejected claims. |
| 9. Payouts | Partner profile or Payouts, date range, selected approved rows, reservation, proof, reference, method, notes, adjustments and statements | Partial settlements select whole visits. No partial payment of one visit. Confirm actual transfer and reconciliation policy. |
| 10. Reports | Admin detail and CSV include contact, verification flag and voucher code. Partner access is branch-scoped. Reports groups settlements by partner for a Dhaka date range. | Review access to personal data and large data volumes before launch. |
| 11. Notifications | Encrypted settings, editable templates, fixed-destination local samples, immediate redemption confirmation, expiry and receipt reminders, delivery history | SMTP, SMS and webhook transports remain simulated. Upmind owns the ready email. |
| 12. Environments | Direct local demo administrator can inspect the Test Inbox. Live requests fail closed. | Separate Live infrastructure, authenticated workspace switch, credentials and isolation rehearsal remain outstanding. |
| 13. Upmind | HMAC verification, review, retries, signed local receiver, redacted recent response status and timing | Private API guide, published test vector, approved receiver and production verification remain unavailable. |
| 14. UI | Responsive admin tables, dialogs, reports and mobile redemption. Related partner and customer functions share dashboard sections. | Physical camera, Safari, accessibility and final brand review. |
| 15–17. Operations | Local MySQL, private files, proxy allowlist, isolated regression, restore and compatible build checks, deployment runbook | Enhance staging with trusted ingress, TLS, backups, monitoring and actual release rollback. |

## Policy choices to verify

- Manual Test grants require an existing customer and a unique reference. The reserved prefix `TEST:` cannot be signed through the v1 invoice schema. Manual grants have no associated billing action or voucher-ready email.
- Percentage discounts round down to whole poisha before applying the cap. A zero-poisha discount is refused. Any remaining cap is forfeited. Existing fixed vouchers retain their original value.
- An expiry reminder becomes eligible in the final 24 hours. A missing receipt becomes eligible 24 hours after redemption. Each has a unique queue key. Run the worker regularly. Test operation writes local messages only.
- Removing a manager designation takes away business management through that membership. Separate assigned branch memberships remain effective until removed.
- Signing keys remain server-side. Integration history stores response categories and timing. It deliberately excludes request bodies, signatures, secrets, and raw OTPs.
