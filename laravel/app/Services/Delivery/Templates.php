<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;

final class Templates
{
    private const DEFINITIONS = [
        'ready_voucher' => ['Voucher ready', 'email', "Your hosting.com Coffee & Food voucher is ready\n\n{offer}\nInvoice: {invoice}\nCoupon code: {code}\nValid until {expiry} (Bangladesh time).\n\nSign in at {url} with {email}. We’ll email you a separate one-time login code.\nChoose a participating branch or scan its QR code. Each voucher can be used once."],
        'manual_voucher' => ['Voucher details', 'sms', 'Hosting.com invoice {invoice} | Voucher {code} | Expires {expiry} | {url}'],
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
        'invoice' => 'INV-204518', 'email' => 'demo@example.test', 'offer' => 'BDT 500 off',
        'expiry' => '14 January 2027, 18:00', 'code' => '000000', 'name' => 'Demo Customer', 'phone' => '01700000000',
        'posCode' => 'HC-7K4M', 'amount' => '400.00', 'url' => 'https://example.test/dashboard',
    ];

    private function definition(string $name): array
    {
        [$event, $label] = array_pad(explode(':', $name, 2), 2, null);
        if ($label !== null && !preg_match('/^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/D', $label)) {
            Access::reject(422, 'invalid_label', 'Use a name of up to 24 letters, digits, spaces, underscores or hyphens.');
        }
        return self::DEFINITIONS[$event] ?? Access::reject(404, 'unknown_template', 'Unknown message template.');
    }

    private function tokens(string $body): array
    {
        preg_match_all('/\{[a-zA-Z]+\}/', $body, $matches);
        return $matches[0];
    }

    public function render(string $name, string $body, array $fields = self::EXAMPLE): string
    {
        $required = $this->tokens($this->definition($name)[2]);
        $actual = $this->tokens($body);
        $event = explode(':', $name)[0];
        if ($event === 'shop_verification' && in_array('{posCode}', $actual, true)) {
            $required[] = '{posCode}';
        }
        if ($fields === self::EXAMPLE && in_array($event, ['ready_voucher','manual_voucher'], true)) {
            $fields['code'] = $fields['posCode'];
        }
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
        return $event === 'shop_verification' && !isset($values['{posCode}']) ? $text.' POS voucher '.$fields['posCode'].'.' : $text;
    }

    private function locked(string $name): bool
    {
        return in_array(explode(':', $name)[0], ['sms_login', 'verify_phone', 'verify_shop_phone'], true);
    }

    private function subject(string $name): string
    {
        return match ($name) {
            'ready_voucher' => 'Your hosting.com Coffee & Food voucher is ready',
            'email_login' => 'Your hosting.com verification code',
            default => 'Hosting.com · '.$this->definition($name)[0],
        };
    }

    public function message(string $name, ?array $fields = null): array
    {
        [, $channel, $original] = $this->definition($name);
        $saved = DB::table('delivery_templates')->whereIn('name', [$name, '@'.$name])->get()->keyBy('name');
        $body = $this->locked($name) ? $original : ($saved[$name]->body ?? $original);
        return [$channel, $this->render($name, $body, $fields ?? self::EXAMPLE), $saved[$name]->revision ?? 0,
            $channel === 'email' ? ($saved['@'.$name]->body ?? $this->subject($name)) : null];
    }

    public function all(): array
    {
        $saved = DB::table('delivery_templates')->orderBy('name')->get()->keyBy('name');
        $items = [];
        foreach (self::DEFINITIONS as $event => [$label, $channel, $original]) {
            $names = [$event];
            foreach ($saved as $key => $row) {
                if (str_starts_with($key, $event.':')) {
                    $names[] = $key;
                }
            }
            foreach ($names as $name) {
                $locked = $this->locked($name);
                $body = $locked ? $original : ($saved[$name]->body ?? $original);
                $items[] = compact('name', 'event', 'label', 'channel', 'original', 'body', 'locked') + [
                    'variant' => explode(':', $name, 2)[1] ?? null,
                    'subject' => $channel === 'email' ? ($saved['@'.$name]->body ?? $this->subject($event)) : '',
                    'defaultSubject' => $channel === 'email' ? $this->subject($event) : '',
                    'required' => $this->tokens($original), 'revision' => $saved[$name]->revision ?? 0,
                    'preview' => $this->render($name, $body),
                ];
            }
        }
        return $items;
    }

    public function save(string $actor, string $name, string $body, int $revision, ?string $subject = null): array
    {
        $preview = $this->render($name, $body);
        if ($this->locked($name)) {
            Access::reject(422, 'fixed_otp', 'BulkSMSBD requires the standard OTP format.');
        }
        if ($subject !== null && $this->definition($name)[1] !== 'email') {
            Access::reject(422, 'invalid_subject', 'Only email templates have subjects.');
        }
        return DB::transaction(function () use ($actor, $name, $body, $revision, $preview, $subject) {
            DB::table('delivery_templates')->insertOrIgnore(compact('name', 'body'));
            $changed = DB::table('delivery_templates')->where(compact('name', 'revision'))->increment('revision', 1, compact('body'));
            if (!$changed) {
                Access::reject(409, 'stale_template', 'That name is taken or the template changed. Reload or choose a new name.');
            }
            $revision++;
            if ($subject !== null) {
                DB::table('delivery_templates')->updateOrInsert(['name' => '@'.$name], ['body' => $subject, 'revision' => $revision]);
            }
            Access::audit($actor, 'template.updated', $name, compact('revision'));
            return compact('body', 'revision', 'preview');
        }, 3);
    }
}
