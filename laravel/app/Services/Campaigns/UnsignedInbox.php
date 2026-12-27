<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Services\Auth\Access;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

final class UnsignedInbox
{
    public static function enabled(): bool
    {
        return config('campaign.unsigned_inbox') === true && config('campaign.mode') === 'test';
    }

    public static function handles(Request $request): bool
    {
        return self::enabled() && $request->routeIs('invoice.paid')
            && !$request->headers->has('X-Upmind-Signature')
            && !$request->headers->has('X-Upmind-Timestamp');
    }

    public function accept(array $body, bool $signed = false): void
    {
        $data = validator($body, [
            'email' => 'required|string|email:filter|max:254',
            'customerName' => 'sometimes|nullable|string|max:120',
            'customerId' => ['sometimes','nullable','string','regex:/^[A-Za-z0-9_.:-]{1,128}$/D'],
            'phone' => ['sometimes','nullable','string','regex:/^\+?[0-9][0-9 -]{5,22}$/D'],
            'invoiceNumber' => ['sometimes','nullable','string',InvoiceIntake::NUMBER],
            'amountMinor' => 'sometimes|integer:strict|between:0,999999999999',
            'currency' => 'required_with:amountMinor|string|size:3|alpha:ascii',
            'paymentStatus' => 'sometimes|string|max:32',
            'paidAt' => 'sometimes|string|date_format:Y-m-d\TH:i:s\Z',
        ])->validate();
        // Only server-side signature verification may set this field.
        if ($signed) {
            $data['authenticated'] = true;
        }
        ksort($data);
        if ($signed && !empty($data['invoiceNumber'])) {
            \Illuminate\Support\Facades\DB::transaction(function () use ($data) {
                app(SyncRequests::class)->enqueue($data);
                $this->records($data);
            }, 3);
            return;
        }
        $this->records($data);
    }

    // The temporary inbox is separate from the persistent manual review queue.
    public function records(?array $submission = null): array
    {
        $path = Storage::disk('local')->path('unsigned-inbox.enc');
        $lock = fopen($path.'.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX)) {
            throw new RuntimeException('Inbox unavailable.');
        }
        try {
            clearstatcache(true, $path);
            $rows = is_file($path) ? json_decode(Crypt::decryptString(file_get_contents($path)), true, 8, JSON_THROW_ON_ERROR) : [];
            $keep = array_filter($rows, fn ($row) => $row['received'] > now()->subDays(7)->timestamp);
            if ($submission !== null) {
                $key = hash('sha256', json_encode($submission, JSON_THROW_ON_ERROR));
                if (!isset($keep[$key]) && count($keep) >= 500) {
                    Access::reject(503, 'inbox_full', 'Inbox capacity reached.');
                }
                $keep[$key] ??= ['received' => now()->timestamp] + $submission;
            }
            if ($keep !== $rows) {
                $cipher = Crypt::encryptString(json_encode($keep, JSON_THROW_ON_ERROR));
                if (file_put_contents($path.'.new', $cipher) !== strlen($cipher) || !rename($path.'.new', $path)) {
                    throw new RuntimeException('Inbox write failed.');
                }
            }
            return array_reverse(array_values($keep));
        } finally {
            fclose($lock);
        }
    }
}
