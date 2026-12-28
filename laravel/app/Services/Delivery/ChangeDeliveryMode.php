<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use App\Models\DeliverySetting;
use App\Services\Auth\Access;
use Illuminate\Support\Facades\DB;

final class ChangeDeliveryMode
{
    public function __construct(private ProviderCheck $provider)
    {
    }

    public function apply(string $actor, array $data): array
    {
        if ($data['mode'] === 'live' && !DeliveryPolicy::hosted()) {
            Access::reject(422, 'restricted', 'Live delivery requires the Enhance site.');
        }
        if ($data['mode'] === 'live') {
            Access::limit('delivery-enable:'.$actor, 10, 600);
        }
        return DB::transaction(function () use ($actor, $data) {
            DB::table('delivery_mode')->insertOrIgnore(['id' => 1]);
            $mode = DB::table('delivery_mode')->where('id', 1);
            if ($mode->lockForUpdate()->value('revision') !== $data['revision']) {
                Access::reject(409, 'stale', 'Delivery mode changed. Refresh this page.');
            }
            if ($data['mode'] === 'live') {
                $providers = DeliverySetting::query()->whereIn('channel', ['email','sms'])
                    ->whereNotNull('encrypted_secret')->sharedLock()->pluck('revision', 'channel')
                    ->filter(fn ($revision, $channel) => DeliveryPolicy::enabled($channel))->all();
                $channels = array_keys($providers);
                if (!$channels) {
                    Access::reject(422, 'restricted', 'Enable and save at least one provider before switching to Live.');
                }
                $confirmed = $data['providers'] ?? [];
                ksort($providers);
                ksort($confirmed);
                if ($providers !== $confirmed) {
                    Access::reject(409, 'stale', 'Provider settings changed. Reload and review the delivery channels.');
                }
                foreach ($channels as $channel) {
                    $list = explode(',', (string)config('campaign.recipients.'.$channel));
                    if (!DeliveryPolicy::broad($channel)) {
                        foreach ($list as $entry) {
                            if (!DeliveryPolicy::destination($channel, $entry)) {
                                Access::reject(422, 'recipient', "Set a valid $channel recipient list in Enhance.");
                            }
                        }
                    }
                    $this->provider->settings($channel);
                }
            }
            $mode->increment('revision', 1, ['mode' => $data['mode']]);
            $data['revision']++;
            Access::audit($actor, 'delivery.mode', '1', $data);
            return $data;
        });
    }
}
