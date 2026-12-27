# Live SMS and email on campaign.eyhost.top

The Super Admin delivery switch controls new email and SMS jobs. The campaign database remains in Test mode. Upmind events and transfers stay simulated, invoice intake stays disabled and the health endpoint continues to describe the campaign workspace. Keep access restricted while testing.

## Upgrade the existing site

1. Confirm the permanent Enhance GitHub build script runs `bash scripts/deploy-enhance.sh` with Node 22 on PATH. Remove any first-install argument. Preserve the MariaDB socket, database, credentials, private storage and encryption keys.
2. Edit `$HOME/campaign-shared/.env` using the website SSH account. Replace existing entries in place and add missing keys once. Keep `APP_ENV=enhance` and `APP_MODE=test`. Set the exact approved SMTP hostname used in Settings. Substitute your own destinations in this example.

```dotenv
EMAIL_DELIVERY_MODE=allowlist
TEST_SMTP_HOST=mail.example.org
TEST_EMAIL_ALLOWLIST=your-address@example.org
SMS_DELIVERY_MODE=allowlist
TEST_SMS_ALLOWLIST=+8801XXXXXXXXX
```

3. Deploy the updated migration branch normally. Laravel caches settings at build time. Verify `php artisan campaign:verify` in `$HOME/deploys/current/laravel`. Never reinitialize an existing database. If the upgrade fails, restore the original local delivery settings before refreshing configuration on the old version.
4. Sign in again as the owner via /superass and open [Settings → Email & SMS](https://campaign.eyhost.top/dashboard#settings/delivery). The session must be less than 15 minutes old for changes. Save the SMTP username, password, From address, exact host and either port 465 with TLS or 587 with STARTTLS. Save the approved BulkSMSBD sender ID and API key. Its HTTPS endpoint is fixed. Leave saved password and key inputs blank to keep them.
5. Use **Test SMTP connection** and **Check SMS balance**. These authenticate or query the provider without sending a message. A balance response does not verify sender approval or phone receipt. Check approved outbound IPs and network permissions if the provider rejects the request.
6. Review the confirmation and select **Live**. Use **Send test email** and **Send test SMS** with approved recipients. Check the Deliveries page. Process pending deliveries manually or let the existing one-minute cron run `php artisan campaign:deliver`. This processes all due jobs. Verify receipt in your actual mailbox and on your phone. Local samples and saved-credential checks always stay local.

## Recipient scope and stopping delivery

Use comma-separated addresses and Bangladesh mobile numbers to limit the initial test. The worker normalizes 01, 8801 and +8801 formats. A channel set to local stays local. Messages outside the selected scope stay local. A manual external test to an unapproved recipient is rejected.

For all eligible recipients, switch delivery to Test first, review existing campaigns and reminder recipients, then replace only the two recipient entries below. Deploy again and explicitly switch delivery back to Live. This includes OTPs, invitations, new vouchers, shop notifications and new reminders for existing records. SMS charges may apply.

```dotenv
TEST_EMAIL_ALLOWLIST="*"
TEST_SMS_ALLOWLIST="8801*"
```

The email wildcard excludes .test addresses. The SMS wildcard covers Bangladesh mobile prefixes 013 through 019. Keep the exact SMTP host and both allowlist delivery modes. Protect the admin account and apply delivery budgets at the provider.

Switch back to Test to stop new external jobs and invalidate queued provider submissions. Already submitted messages cannot be recalled. Test inbox entries never become real messages. If settings change, pending external jobs tied to the older settings fail closed. External submissions are attempted once. Check the provider before requesting a fresh message after a timeout or uncertain result. The delivery log records acceptance separately from phone confirmation.

Before rolling back to a local-only release, switch to Test, pause cron and manual processing, wait for any current sends to finish, restore both delivery modes to local and rebuild the cached configuration. Keep the database and keys intact.

## SMS-only activation and troubleshooting

If SMTP is still blank, save just the SMS gateway and enable Live. Email stays in the local inbox. The confirmation lists the scope for each saved, enabled channel. Switch to Test before adding SMTP or replacing a key, then review the scope and enable Live again. If another tab changed provider settings, reload before confirming. Keep real recipient lists narrow while testing.

A dashboard limit includes a retry delay in seconds. Each provider has a separate limit of five connection or balance checks per minute per administrator. Test sends have a separate ten-per-hour limit per channel. Previews, saves and Live activation use separate counters. Switching back to Test does not consume a delivery quota. A successful balance check verifies API access only.

The application submits one form-encoded HTTPS POST per SMS to BulkSMSBD using api_key, senderid, number, type=text and message. The SMS OTP format is “Your Hosting.com OTP is {code}”. The balance request sends only api_key to getBalanceApi. Keep credentials out of URLs and logs. Replace any exposed key at the provider and save the replacement in the dashboard.

| BulkSMSBD code | Action |
| --- | --- |
| 202 | Submission accepted. Confirm receipt on the phone. |
| 1002 | Verify the approved sender ID and its status. |
| 1007 | Check available credit. |
| 1012 | Ask the provider about Bengali text requirements for this sender. |
| 1031 | Complete account verification. |
| 1032 | Confirm the website's outbound IP with the host and have BulkSMSBD approve it. |

## Email and SMS templates

Sign in as the Super Admin and open Settings → Email & SMS. The Delivery settings tab groups credentials, live connection checks and test sends by provider. Local checks use the Test inbox without contacting the provider.

Open Email templates or SMS templates. Choose the event that should send the message. The active template is used for new jobs. Add template creates a named copy for that event. Use a distinct name of up to 24 letters, digits, spaces, underscores or hyphens. Email subjects are plain text. Click a variable to insert it at the cursor in the body. Include each required variable once. Shop verification appends the POS code automatically unless you place {posCode} in the message yourself. The three BulkSMSBD verification-code formats are read-only.

Preview with sample data before saving changed text. Saving the active template changes future messages immediately. Saving a named version keeps it separate until you click Use for future messages and confirm. This copies the subject and text to the active template. Editing the named copy later does not change the active version. Use default text, preview and save to restore the original. Previously queued messages keep their contents.

Settings → Add Users lists active administrators for staff signed in with a password. Search by email, select Remove and confirm to revoke another administrator's access and end their sessions. Your own account and the Super Admin cannot be removed.

## Voucher approval messages

With campaign-managed voucher email, each successful single or bulk request approval queues one Voucher ready email and one Voucher details SMS for the same code. SMS prefers the customer's verified mobile. Otherwise it uses the signed submission number if valid for Bangladesh and not linked to someone else. An unavailable or conflicting phone leaves email queued and the result indicates the SMS was skipped. The submitted number is never verified for sign-in by this action.

Live delivery still requires each channel to be enabled, configured and allowed for the recipient. Inspect Deliveries to confirm the worker outcome. Approving the same request again cannot create new messages. A rejected request, a rolled-back batch, a customer import and a deployment do not send approval messages. Automatic issuance and explicit resends retain their existing channel behavior.
