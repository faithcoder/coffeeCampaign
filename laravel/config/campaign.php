<?php

declare(strict_types=1);

return [
    'valid_delivery' => in_array(env('EMAIL_DELIVERY_MODE'), ['local','allowlist'], true)
        && in_array(env('SMS_DELIVERY_MODE'), ['local','allowlist'], true),
    'recipients' => ['email' => env('TEST_EMAIL_ALLOWLIST', ''), 'sms' => env('TEST_SMS_ALLOWLIST', '')],
    'admin' => env('CAMPAIGN_ADMIN_ENABLED', false),
    'delivery' => env('CAMPAIGN_DELIVERY_ENABLED', false),
    'worker' => env('CAMPAIGN_WORKER_ENABLED', false),
    'smtp_host' => env('TEST_SMTP_HOST'),
    'checks' => [
        'email' => env('EMAIL_DELIVERY_MODE') === 'allowlist',
        'sms' => env('SMS_DELIVERY_MODE') === 'allowlist',
    ],
    'finance' => env('CAMPAIGN_FINANCE_ENABLED', false),
    'counter' => env('CAMPAIGN_COUNTER_ENABLED', false),
    'management' => env('CAMPAIGN_MANAGEMENT_ENABLED', false),
    'upmind_key' => env('UPMIND_SIGNING_SECRET'),
    'mail_suppressed' => env('UPMIND_EMAIL_SUPPRESSED', false),
    'callback_enabled' => env('UPMIND_WEBHOOK_ENABLED', false),
    'callback_key' => env('UPMIND_WEBHOOK_SECRET'),
    'callback_url' => env('UPMIND_WEBHOOK_URL'),
    'unsigned_inbox' => env('UPMIND_UNSIGNED_INBOX', false),
    'intake' => env('INVOICE_INTAKE_ENABLED', false),
    'review' => env('TEST_UPMIND_REVIEW_ONLY', false),
    'email_owner' => env('TEST_VOUCHER_EMAIL_OWNER', 'upmind'),
    'mode' => env('APP_MODE', 'test'),
    'auth' => env('CAMPAIGN_AUTH_ENABLED', false),
    'signing' => env('TEST_SIGNING_SECRET'),
    'encryption' => env('TEST_ENCRYPTION_KEY'),
    'ip_mode' => env('CLIENT_IP_MODE', 'proxy'),
    'proxies' => env('TRUSTED_PROXY_CIDRS', ''),
    'legacy' => env('LEGACY_SCRYPT_ENABLED', false),
    'demo' => env('LOCAL_DEMO_ADMIN', false),
    'require_mfa' => env('TEST_ADMIN_MFA_REQUIRED', true),
];
