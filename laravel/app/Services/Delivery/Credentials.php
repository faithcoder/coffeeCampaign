<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;

final class Credentials
{
    // The shared Node release stores hex IV, authentication tag and ciphertext.
    private function seal(#[\SensitiveParameter] string $secret): string
    {
        $iv = random_bytes(12);
        $body = openssl_encrypt($secret, 'aes-256-gcm', hex2bin(config('campaign.encryption')), OPENSSL_RAW_DATA, $iv, $tag);
        if ($body === false) {
            Access::reject(503, 'encryption_key', 'Credential storage unavailable.');
        }
        return implode(':', array_map('bin2hex', [$iv, $tag, $body]));
    }

    public function open(#[\SensitiveParameter] ?string $encrypted): string
    {
        if (preg_match('/^([a-f0-9]{24}):([a-f0-9]{32}):((?:[a-f0-9]{2})+)$/D', $encrypted ?? '', $parts)) {
            $value = openssl_decrypt(
                hex2bin($parts[3]),
                'aes-256-gcm',
                hex2bin(config('campaign.encryption')),
                OPENSSL_RAW_DATA,
                hex2bin($parts[1]),
                hex2bin($parts[2])
            );
            if ($value !== false && $value !== '') {
                return $value;
            }
        }
        Access::reject(422, 'credential_unreadable', 'Cannot open the saved Test credential. Check the encryption key.');
    }

    public function configuration(#[\SensitiveParameter] array $input): array
    {
        $email = ($input['channel'] ?? null) === 'email';
        $rules = [
            'channel' => 'required|in:email,sms', 'revision' => 'required|integer:strict|min:0',
            'secret' => 'nullable|string|max:1024',
        ] + ($email ? [
            'host' => ['bail', 'required', 'string', 'max:253', fn ($field, $host, $fail) =>
                filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME) ?: $fail('Invalid hostname.')],
            'port' => 'required|integer:strict|between:1,65535', 'tls' => 'required|in:TLS,STARTTLS',
            'username' => 'required|string|max:254', 'sender' => 'required|string|email:filter|max:254',
            'senderName' => ['nullable', 'string', 'max:100', 'not_regex:/[\r\n]/'],
        ] : [
            'provider' => 'required|string|max:100', 'sender' => ['required', 'string', 'regex:/^[a-zA-Z0-9 ._-]{1,32}$/D'],
            'endpoint' => ['nullable', 'string', 'max:400', 'url:https', 'not_regex:~[?#@]~'],
        ]);
        if (array_diff_key($input, $rules)) {
            Access::reject(422, 'invalid_fields', 'Unexpected provider fields.');
        }
        $data = validator($input, $rules)->validate();
        unset($data['secret'], $data['revision'], $data['channel']);
        return array_map(fn ($value) => $value ?? '', $data);
    }

    public function listing(object $row): array
    {
        $config = json_decode($row->configuration, true, flags: JSON_THROW_ON_ERROR);
        $public = ['channel' => $row->channel, 'revision' => $row->revision];
        unset($config['secret']);
        return $public + $this->configuration($public + $config) + ['configured' => (bool) $row->configured];
    }

    public function save(string $actor, #[\SensitiveParameter] array $input): array
    {
        $configuration = $this->configuration($input);
        $channel = $input['channel'];
        $revision = $input['revision'];
        $secret = $input['secret'] ?? '';
        $encrypted = $secret === '' ? null : $this->seal($secret);
        return DB::transaction(function () use ($actor, $channel, $revision, $encrypted, $configuration) {
            if (DeliveryPolicy::enabled($channel) && DeliveryPolicy::state(true)['mode'] === 'live') {
                Access::reject(409, 'live', 'Switch to Test before changing provider settings.');
            }
            DB::table('delivery_settings')->insertOrIgnore(['channel' => $channel, 'configuration' => '{}']);
            $query = DB::table('delivery_settings')->where('channel', $channel);
            $row = $query->lockForUpdate()->first();
            if ($row->revision !== $revision) {
                Access::reject(409, 'stale_settings', 'Settings changed. Reload before saving.');
            }
            if (!$encrypted && !$row->encrypted_secret) {
                Access::reject(422, 'secret_required', 'Enter a credential for initial setup.');
            }
            $revision++;
            $query->update(['configuration' => json_encode($configuration, JSON_THROW_ON_ERROR),
                'encrypted_secret' => $encrypted ?? $row->encrypted_secret, 'revision' => $revision]);
            Access::audit($actor, 'delivery.settings', $channel, ['revision' => $revision, 'credentialChanged' => $encrypted !== null]);
            return compact('channel', 'revision') + $configuration + ['configured' => true];
        }, 3);
    }
}
