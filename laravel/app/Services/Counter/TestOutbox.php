<?php

declare(strict_types=1);

namespace App\Services\Counter;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

final class TestOutbox
{
    private const TEMPLATES = [
        'payout_statement' => 'Sign in to review your latest settlement. {url}',
        'partner_invitation' => 'Verify your invited email to accept the branch assignment. This invitation expires in 48 hours. {url}',
        'shop_verification' => '{name}, {phone}. Requested discount BDT {amount}.',
        'verify_shop_phone' => 'Your Hosting.com OTP is {code}',
        'redemption_success' => 'Your voucher was redeemed for BDT {amount}. Upload your receipt or review the visit. {url}',
    ];

    public function message(string $key, string $template, string $to, array $fields): void
    {
        $saved = DB::table('delivery_templates')->where('name', $template)->first();
        $default = self::TEMPLATES[$template];
        $body = $template === 'verify_shop_phone' ? $default : ($saved->body ?? $default);
        $replacements = [];
        foreach ($fields as $field => $value) {
            $placeholder = '{'.$field.'}';
            if (str_contains($default, $placeholder) && substr_count($body, $placeholder) !== 1) {
                throw new RuntimeException('Invalid delivery template');
            }
            $replacements[$placeholder] = $value;
        }
        $text = strtr($body, $replacements);
        if ($template === 'shop_verification') {
            $text .= ' POS voucher '.$fields['posCode'].'.';
        }
        $kind = in_array($template, ['verify_shop_phone','shop_verification'], true) ? 'sms' : 'email';
        $this->enqueue($key, $kind, [
            'to' => $to, 'template' => $template, 'message' => $text, 'templateRevision' => $saved->revision ?? 0,
        ] + array_intersect_key($fields, array_flip(['url','code','posCode','intentId'])));
    }

    public function enqueue(string $key, string $kind, array $payload): void
    {
        // Never set an external transport. These rows are consumed by the local Test worker.
        DB::table('delivery_outbox')->insert([
            'id' => (string)Str::uuid(), 'delivery_key' => $key, 'kind' => $kind,
            'payload' => json_encode($payload, JSON_THROW_ON_ERROR),
            'next_run' => DB::raw('UTC_TIMESTAMP(3)'), 'queued_at' => DB::raw('UTC_TIMESTAMP(3)'),
        ]);
    }
}
