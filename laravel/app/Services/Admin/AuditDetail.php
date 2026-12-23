<?php

declare(strict_types=1);

namespace App\Services\Admin;

final class AuditDetail
{
    public static function read(string $json): object
    {
        $detail = json_decode($json, false, flags: JSON_THROW_ON_ERROR);
        return (object) self::filter($detail);
    }

    private static function filter(mixed $value): mixed
    {
        if (!is_object($value) && !is_array($value)) {
            return $value;
        }
        $safe = [];
        foreach ($value as $key => $item) {
            $field = strtolower(str_replace(['_', '-'], '', (string) $key));
            if (preg_match('/password|secret|apikey|token|passphrase|authorization|cookie|signature|digest|validatedcode|^otp$|^code$|^pin$|pinhash|^payload$/', $field)) {
                continue;
            }
            $safe[$key] = self::filter($item);
        }
        return is_object($value) ? (object) $safe : $safe;
    }
}
