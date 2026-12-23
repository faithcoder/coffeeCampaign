<?php

declare(strict_types=1);

return [
    'mode' => env('APP_MODE', 'test'),
    'auth' => env('CAMPAIGN_AUTH_ENABLED', false),
    'signing' => env('TEST_SIGNING_SECRET'),
    'encryption' => env('TEST_ENCRYPTION_KEY'),
    'proxies' => env('TRUSTED_PROXY_CIDRS', ''),
    'legacy' => env('LEGACY_SCRYPT_ENABLED', false),
    'demo' => env('LOCAL_DEMO_ADMIN', false),
    'require_mfa' => env('TEST_ADMIN_MFA_REQUIRED', true),
];
