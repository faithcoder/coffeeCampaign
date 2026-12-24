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
