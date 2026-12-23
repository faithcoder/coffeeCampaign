<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;

final class Templates
{
    private const DEFINITIONS = [
        'email_login' => ['Email sign-in', 'email', 'Your verification code is {code}. It expires in five minutes.'],
        'sms_login' => ['SMS sign-in', 'sms', 'Your Hosting.com OTP is {code}'],
        'verify_phone' => ['Phone verification', 'sms', 'Your Hosting.com OTP is {code}'],
        'verify_shop_phone' => ['Branch phone verification', 'sms', 'Your Hosting.com OTP is {code}'],
        'shop_verification' => ['Shop verification', 'sms', '{name}, {phone}. Requested discount BDT {amount}.'],
        'voucher_expiry' => ['Voucher expiry reminder', 'email', 'Your voucher expires within 24 hours. Check the expiry time and participating branches. {url}'],
        'redemption_success' => ['Successful redemption', 'email', 'Your voucher was redeemed for BDT {amount}. Upload your receipt or review the visit. {url}'],
        'receipt_reminder' => ['Receipt reminder', 'email', 'Sign in to upload your receipt or check its review status. {url}'],
        'payout_statement' => ['Partner statement', 'email', 'Sign in to review your latest settlement. {url}'],
        'partner_invitation' => ['Partner invitation', 'email', 'Verify your invited email to accept the branch assignment. This invitation expires in 48 hours. {url}'],
    ];
    private const EXAMPLE = [
        'code' => '000000', 'name' => 'Demo Customer', 'phone' => '01700000000',
        'posCode' => 'HC-7K4M', 'amount' => '400.00', 'url' => 'https://example.test/dashboard',
    ];

    private function definition(string $name): array
    {
        return self::DEFINITIONS[$name] ?? Access::reject(404, 'unknown_template', 'Unknown message template.');
    }

    private function tokens(string $body): array
    {
        preg_match_all('/\{[a-z]+\}/', $body, $matches);
        return $matches[0];
    }

    public function render(string $name, string $body, array $fields = self::EXAMPLE): string
    {
        $required = $this->tokens($this->definition($name)[2]);
        $actual = $this->tokens($body);
        sort($required);
        sort($actual);
        if ($actual !== $required || strpbrk(str_replace($actual, '', $body), '{}') !== false) {
            Access::reject(422, 'invalid_template', 'Use each required placeholder exactly once.');
        }
        $values = [];
        foreach ($required as $token) {
            $values[$token] = $fields[trim($token, '{}')] ?? throw new \LogicException('Missing message field.');
        }
        $text = strtr($body, $values);
        return $name === 'shop_verification' ? $text.' POS voucher '.$fields['posCode'].'.' : $text;
    }

    public function message(string $name, ?array $fields = null): array
    {
        [, $channel, $original] = $this->definition($name);
        $saved = DB::table('delivery_templates')->where('name', $name)->first();
        // Keep the fixed SMS OTP wording used by the existing gateway.
        $body = $channel === 'sms' && isset($fields['code']) ? $original : ($saved->body ?? $original);
        return [$channel, $this->render($name, $body, $fields ?? self::EXAMPLE), $saved->revision ?? 0];
    }

    public function all(): array
    {
        $saved = DB::table('delivery_templates')->get()->keyBy('name');
        $items = [];
        foreach (self::DEFINITIONS as $name => [$label, $channel, $original]) {
            $body = $saved[$name]->body ?? $original;
            $items[] = compact('name', 'label', 'channel', 'original', 'body') + [
                'required' => $this->tokens($original), 'revision' => $saved[$name]->revision ?? 0,
                'preview' => $this->render($name, $body),
            ];
        }
        return $items;
    }

    public function save(string $actor, string $name, string $body, int $revision): array
    {
        $preview = $this->render($name, $body);
        return DB::transaction(function () use ($actor, $name, $body, $revision, $preview) {
            DB::table('delivery_templates')->insertOrIgnore(compact('name', 'body'));
            $changed = DB::table('delivery_templates')->where(compact('name', 'revision'))->increment('revision', 1, compact('body'));
            if (!$changed) {
                Access::reject(409, 'stale_template', 'This template changed. Reload before editing it again.');
            }
            $revision++;
            Access::audit($actor, 'template.updated', $name, compact('revision'));
            return compact('body', 'revision', 'preview');
        }, 3);
    }
}
