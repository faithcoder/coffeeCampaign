<?php

declare(strict_types=1);

namespace App\Services\Counter;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use App\Services\Delivery\Templates;

final class TestOutbox
{
    public function __construct(private Templates $templates)
    {
    }

    public function message(string $key, string $template, string $to, array $fields): void
    {
        $name = $template === 'login_otp' ? $fields['channel'].'_login' : $template;
        [$kind, $text, $revision, $subject] = $this->templates->message($name, $fields);
        $this->enqueue($key, $kind, [
            ...($subject ? ['subject' => $subject] : []),
            'to' => $to, 'template' => $template, 'message' => $text, 'templateRevision' => $revision,
        ] + array_intersect_key($fields, array_flip(['url','code','posCode','intentId'])));
    }

    public function enqueue(string $key, string $kind, array $payload): void
    {
        if (in_array($kind, ['email', 'sms'], true) && !str_starts_with($key, 'preview:')) {
            $payload = \App\Services\Delivery\DeliveryPolicy::stamp($kind, $payload);
        }
        DB::table('delivery_outbox')->insert([
            'id' => (string)Str::uuid(), 'delivery_key' => $key, 'kind' => $kind,
            'payload' => json_encode($payload, JSON_THROW_ON_ERROR),
            'next_run' => DB::raw('UTC_TIMESTAMP(3)'), 'queued_at' => DB::raw('UTC_TIMESTAMP(3)'),
        ]);
    }
}
