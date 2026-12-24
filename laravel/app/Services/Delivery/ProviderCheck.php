<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;
use Throwable;

final class ProviderCheck
{
    public function __construct(private Credentials $credentials)
    {
    }

    public function enabled(string $channel): bool
    {
        return DeliveryPolicy::enabled($channel)
            || (app()->environment('staging') && config('campaign.checks.'.$channel) === true);
    }

    public function settings(string $channel, ?int $revision = null): array
    {
        if (!$this->enabled($channel)) {
            Access::reject(403, 'disabled', 'External checks are disabled.');
        }
        $row = DB::table('delivery_settings')->where('channel', $channel)->sharedLock()->first()
            ?? Access::reject(422, 'setup', "Save $channel settings first.");
        if ($revision !== null && $revision !== $row->revision) {
            Access::reject(409, 'stale', 'Provider settings changed.');
        }
        $config = $this->credentials->configuration(['channel' => $channel, 'revision' => $row->revision]
            + json_decode($row->configuration, true, flags: JSON_THROW_ON_ERROR));
        if ($channel === 'sms') {
            if (strtolower($config['provider']) !== 'bulksmsbd'
                || !in_array($config['endpoint'] ?? '', ['', 'https://bulksmsbd.net/api/smsapi'], true)) {
                Access::reject(422, 'setup', 'Use BulkSMSBD and its HTTPS endpoint.');
            }
        } elseif ($config['host'] !== config('campaign.smtp_host')
            || !in_array([$config['port'], $config['tls']], [[465, 'TLS'], [587, 'STARTTLS']], true)) {
            Access::reject(422, 'setup', 'Match TEST_SMTP_HOST and use TLS on 465 or STARTTLS on 587.');
        }
        return [$config, $this->credentials->open($row->encrypted_secret)];
    }

    public function verify(string $channel): string
    {
        [$config, $secret] = $this->settings($channel);
        if ($channel === 'sms') {
            return $this->balance($secret);
        }
        $this->smtp($config, $secret);
        return 'SMTP authentication succeeded.';
    }

    public function submit(string $channel, #[\SensitiveParameter] array $payload): void
    {
        if (!DeliveryPolicy::allowed($channel, $payload['to']) || !is_int($payload['providerRevision'] ?? null)
            || empty($payload['message'])) {
            Access::reject(422, 'restricted', 'Recipient or provider is unavailable.');
        }
        [$config, $secret] = $this->settings($channel, $payload['providerRevision']);
        $to = DeliveryPolicy::destination($channel, $payload['to']);
        if ($channel === 'sms') {
            $this->sms($secret, $config['sender'], $to, $payload['message']);
            return;
        }
        $mail = (new Email())->from(new Address($config['sender'], ($config['senderName'] ?? null) ?: 'Hosting.com'))
            ->to(new Address($to))->subject($payload['subject'] ?? 'Hosting.com · '.str_replace('_', ' ', $payload['template']))
            ->text($payload['message']);
        $this->smtp($config, $secret, $mail);
    }

    private function smtp(array $config, #[\SensitiveParameter] string $secret, ?Email $mail = null): void
    {
        try {
            $transport = new SmtpProbe($config['host'], $config['port'], $config['port'] === 465);
            if ($transport->verifyMailbox($config['username'], $secret, $mail)) {
                return;
            }
        } catch (Throwable) {
            // Avoid forwarding provider dialogue or credentials.
        }
        Access::reject(422, 'provider_error', 'SMTP failed. Check TLS, host, sender and mailbox credentials.');
    }

    private function rejection(mixed $code): ?string
    {
        if (!is_string($code) && !is_int($code)) {
            return null;
        }
        $reason = match ((string)$code) {
            '1001' => 'Invalid mobile number.',
            '1002' => 'Sender ID is incorrect or disabled.',
            '1003' => 'Check required fields.',
            '1005' => 'Provider internal error.',
            '1006' => 'Balance validity unavailable.',
            '1007' => 'Insufficient credit.',
            '1011' => 'User not found. Check the API key.',
            '1012' => 'This sender requires Bengali text.',
            '1013', '1014', '1015' => 'Check sender and gateway assignment.',
            '1016', '1017', '1019', '1021' => 'Check sender pricing with BulkSMSBD.',
            '1018' => 'Account disabled.',
            '1020' => 'Parent account unavailable.',
            '1031' => 'Account verification required.',
            '1032' => 'Ask BulkSMSBD to approve the server outbound IP.',
            default => null,
        };
        return $reason ? "BulkSMSBD $code. $reason" : null;
    }

    private function balance(#[\SensitiveParameter] string $secret): string
    {
        try {
            $result = Http::asForm()->withoutRedirecting()->timeout(8)
                ->post('https://bulksmsbd.net/api/getBalanceApi', ['api_key' => $secret]);
            $body = $result->json();
            $balance = $result->json('balance');
            $code = $result->json('response_code') ?? $result->json('status_code') ?? $result->json('code') ?? (is_array($body) ? 200 : $body);
            $reason = $this->rejection($code);
            if ($result->successful() && in_array((string) $code, ['200', '202'], true)
                && preg_match('/^\d+(?:\.\d+)?$/D', (string) $balance)) {
                return 'Balance '.$balance;
            }
        } catch (Throwable) {
            // Never forward provider responses, request bodies or credentials.
        }
        Access::reject(422, 'provider_error', $reason ?? 'BulkSMSBD balance check failed. Check API key, approved server IP and HTTPS access.');
    }

    private function sms(#[\SensitiveParameter] string $secret, string $sender, string $to, #[\SensitiveParameter] string $text): void
    {
        $result = Http::asForm()->withoutRedirecting()->timeout(8)
            ->post('https://bulksmsbd.net/api/smsapi', [
                'api_key' => $secret, 'senderid' => $sender, 'number' => $to, 'type' => 'text', 'message' => $text,
            ]);
        $body = $result->json();
        $code = is_array($body) ? ($body['response_code'] ?? $body['status_code'] ?? $body['code'] ?? null) : $body;
        if (!$result->successful() || !in_array($code, [202, '202'], true)) {
            Access::reject(422, 'provider_error', $this->rejection($code) ?? 'BulkSMSBD did not confirm submission. Check provider status before resending.');
        }
    }
}
