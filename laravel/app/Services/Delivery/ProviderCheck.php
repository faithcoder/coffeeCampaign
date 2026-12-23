<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Throwable;

final class ProviderCheck
{
    public function __construct(private Credentials $credentials)
    {
    }

    public function enabled(string $channel): bool
    {
        return app()->environment('staging') && config('campaign.checks.'.$channel) === true;
    }

    public function verify(string $channel): string
    {
        if (!$this->enabled($channel)) {
            Access::reject(403, 'disabled', 'External checks are disabled.');
        }
        $row = DB::table('delivery_settings')->where('channel', $channel)->first()
            ?? Access::reject(422, 'setup', 'Save provider settings first.');
        $config = $this->credentials->configuration(['channel' => $channel, 'revision' => $row->revision]
            + json_decode($row->configuration, true, flags: JSON_THROW_ON_ERROR));
        $secret = $this->credentials->open($row->encrypted_secret);
        if ($channel === 'sms') {
            if (strtolower($config['provider']) !== 'bulksmsbd'
                || !in_array($config['endpoint'] ?? '', ['', 'https://bulksmsbd.net/api/smsapi'], true)) {
                Access::reject(422, 'setup', 'Use BulkSMSBD and its HTTPS endpoint.');
            }
            return $this->balance($secret);
        }
        if ($config['host'] !== config('campaign.smtp_host')
            || !in_array([$config['port'], $config['tls']], [[465, 'TLS'], [587, 'STARTTLS']], true)) {
            Access::reject(422, 'setup', 'Check approved SMTP host, port and encryption.');
        }
        try {
            $transport = new SmtpProbe($config['host'], $config['port'], $config['port'] === 465);
            $authenticated = $transport->verifyMailbox($config['username'], $secret);
            if ($authenticated) {
                return 'SMTP authentication succeeded.';
            }
        } catch (Throwable) {
            // SMTP exceptions can include the server dialogue.
        }
        Access::reject(422, 'provider_error', 'SMTP check failed. Check TLS and mailbox credentials.');
    }

    private function balance(#[\SensitiveParameter] string $secret): string
    {
        try {
            $result = Http::asForm()->withoutRedirecting()->timeout(8)
                ->post('https://bulksmsbd.net/api/getBalanceApi', ['api_key' => $secret]);
            $balance = $result->json('balance');
            $code = $result->json('response_code') ?? $result->json('status_code') ?? $result->json('code') ?? 200;
            if ($result->successful() && in_array((string) $code, ['200', '202'], true)
                && preg_match('/^\d+(?:\.\d+)?$/D', (string) $balance)) {
                return 'Balance '.$balance;
            }
        } catch (Throwable) {
            // Never forward provider responses, request bodies or credentials.
        }
        Access::reject(422, 'provider_error', 'SMS balance check failed.');
    }
}
