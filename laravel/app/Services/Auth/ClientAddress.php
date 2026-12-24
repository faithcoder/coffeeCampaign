<?php

declare(strict_types=1);

namespace App\Services\Auth;

use Symfony\Component\HttpFoundation\IpUtils;

final class ClientAddress
{
    private function normalized(string $value): ?string
    {
        $bytes = @inet_pton(trim($value));
        if ($bytes === false) {
            return null;
        }
        if (strlen($bytes) === 16 && str_starts_with($bytes, str_repeat("\0", 10)."\xff\xff")) {
            $bytes = substr($bytes, 12);
        }
        return inet_ntop($bytes);
    }

    public function validConfiguration(): bool
    {
        $ranges = config('campaign.proxies');
        return is_string($ranges) && match (config('campaign.ip_mode')) {
            'direct' => $ranges === '',
            'proxy' => $this->validRanges($ranges),
            default => false,
        };
    }

    public function fromRequest(\Illuminate\Http\Request $request): string
    {
        $peer = (string)$request->server('REMOTE_ADDR');
        if (config('campaign.ip_mode') !== 'proxy') {
            return $this->normalized($peer) ?? 'unknown';
        }
        return $this->resolve($peer, implode(',', $request->headers->all('x-forwarded-for')), (string)config('campaign.proxies'));
    }

    public function resolve(string $peer, string $forwarded, string $cidrs): string
    {
        $remote = $this->normalized($peer);
        if (!$remote || !$cidrs || !$forwarded) {
            return $remote ?? 'unknown';
        }
        if (!$this->validRanges($cidrs)) {
            return $remote;
        }
        $trusted = array_map('trim', explode(',', $cidrs));
        $current = $remote;
        foreach (array_reverse(explode(',', $forwarded)) as $hop) {
            if (!IpUtils::checkIp($current, $trusted)) {
                break;
            }
            $current = $this->normalized($hop);
            if (!$current) {
                return $remote;
            }
        }
        return $current;
    }

    public function validRanges(string $cidrs): bool
    {
        $trusted = array_map('trim', explode(',', $cidrs));
        foreach ($trusted as $range) {
            [$network, $bits] = array_pad(explode('/', $range, 2), 2, '');
            if (!filter_var($network, FILTER_VALIDATE_IP) || !ctype_digit($bits)
                || (int)$bits < 1 || (int)$bits > (str_contains($network, ':') ? 128 : 32)) {
                return false;
            }
        }
        return true;
    }
}
