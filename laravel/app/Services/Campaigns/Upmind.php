<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Services\Auth\Access;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

final class Upmind
{
    public static function validateConfig(): void
    {
        $key = config('campaign.upmind_key');
        $callback = config('campaign.callback_key');
        $used = [config('campaign.signing'), config('campaign.encryption'), config('app.key')];
        if (config('campaign.intake') === true || config('campaign.callback_enabled') === true) {
            if (!preg_match('/^[0-9a-f]{64}$/D', (string)$key) || in_array($key, $used, true)
                || config('campaign.email_owner') !== 'app' || config('campaign.mail_suppressed') !== true) {
                throw new RuntimeException('Check dedicated Upmind key and confirmed app-only email ownership.');
            }
        }
        if (config('campaign.callback_enabled') === true) {
            $url = config('campaign.callback_url');
            if (!preg_match('/^[0-9a-f]{64}$/D', (string)$callback) || in_array($callback, [...$used, $key], true)
                || !filter_var($url, FILTER_VALIDATE_URL)
                || !preg_match('~^https://[a-z0-9.-]+[.][a-z]{2,}/[a-zA-Z0-9_./%-]+$~D', (string)$url)) {
                throw new RuntimeException('Check dedicated webhook key and HTTPS receiver URL.');
            }
        }
    }

    public static function authenticate(Request $request): void
    {
        try {
            self::validateConfig();
        } catch (RuntimeException) {
            Access::reject(503, 'not_configured', 'Integration setup incomplete.');
        }
        $stamp = $request->header('X-Upmind-Timestamp', '');
        $signature = $request->header('X-Upmind-Signature', '');
        $message = $stamp."\n".$request->method()."\n/".$request->path()."\n".$request->getContent();
        if (config('campaign.intake') !== true || $request->query->count()
            || count($request->headers->all('x-upmind-timestamp')) !== 1
            || count($request->headers->all('x-upmind-signature')) !== 1
            || !preg_match('/^[a-f0-9]{64}$/D', $signature)
            || !preg_match('/^[0-9]{10}$/D', $stamp)
            || abs(time() - (int)$stamp) > 300
            || !hash_equals(hash_hmac('sha256', $message, config('campaign.upmind_key')), $signature)) {
            Access::reject(401, 'invalid_signature', 'Check request signature and timestamp.');
        }
    }

    public static function target(): ?string
    {
        return config('campaign.callback_enabled') === true ? hash('sha256', config('campaign.callback_url')) : null;
    }

    public static function deliver(array $event): int
    {
        $target = $event['_destination'];
        unset($event['_destination']);
        if (!self::target() || self::target() !== $target) {
            return 0;
        }
        try {
            self::validateConfig();
            $raw = json_encode($event, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            $stamp = (string)time();
            return Http::withoutRedirecting()->timeout(10)->connectTimeout(4)
                ->withHeaders(['User-Agent' => 'HostingCoffeeCampaign/2.0', 'X-Campaign-Timestamp' => $stamp,
                    'X-Campaign-Signature' => hash_hmac('sha256', $stamp."\n".$raw, config('campaign.callback_key'))])
                ->withBody($raw, 'application/json')->post(config('campaign.callback_url'))->status();
        } catch (Throwable) {
            return 0;
        }
    }
}
