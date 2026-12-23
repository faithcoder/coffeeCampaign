<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Services\Auth\Access;
use Symfony\Component\Process\Process;

final class BranchPin
{
    public function encode(#[\SensitiveParameter] string $pin, ?string $salt = null): string
    {
        if (app()->environment('enhance') && !config('campaign.legacy')) {
            return password_hash($pin, PASSWORD_ARGON2ID);
        }
        $process = new Process(['python3', '-I', base_path('tools/branch_pin.py')], null, [], null, 5);
        $process->setInput(json_encode([$pin, $salt], JSON_THROW_ON_ERROR));
        $process->run();
        $encoded = trim($process->getOutput());
        if (!$process->isSuccessful() || !preg_match('/^[a-f0-9]{32}:[a-f0-9]{128}$/D', $encoded)) {
            Access::reject(503, 'not_configured', 'Branch PIN service unavailable.');
        }
        return $encoded;
    }

    public function matches(#[\SensitiveParameter] ?string $pin, ?string $encoded): bool
    {
        if (app()->environment('enhance') && !config('campaign.legacy')) {
            return $pin !== null && $pin !== '' && $encoded !== null && password_verify($pin, $encoded);
        }
        return $pin !== null && $pin !== '' && $encoded !== null
            && preg_match('/^[a-f0-9]{32}:[a-f0-9]{128}$/D', $encoded)
            && hash_equals($encoded, $this->encode($pin, substr($encoded, 0, 32)));
    }
}
