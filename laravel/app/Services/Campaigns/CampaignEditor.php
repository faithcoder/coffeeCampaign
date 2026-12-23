<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Models\Campaign;
use App\Services\Auth\Access;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class CampaignEditor
{
    public function checkWindow(string $state, CarbonImmutable $end): void
    {
        if (in_array($state, Campaign::ISSUING, true) && $end->isPast()) {
            Access::reject(422, 'invalid_dates', 'An issuing campaign must end in the future.');
        }
    }

    public function save(string $actor, array $input, ?string $id): array
    {
        $start = CarbonImmutable::parse($input['startsAt'], 'UTC');
        $end = CarbonImmutable::parse($input['endsAt'], 'UTC');
        if ($end <= $start) {
            Access::reject(422, 'invalid_dates', 'End must follow start.');
        }
        $this->checkWindow($input['state'], $end);
        $minimum = $input['minimumUsdCents'] ?? Eligibility::ATTESTED_MINIMUM;
        if ($input['automatic'] && $minimum !== Eligibility::ATTESTED_MINIMUM) {
            Access::reject(422, 'upstream_threshold', 'The signed invoice feed only attests to the agreed USD 15 threshold.');
        }
        $fields = [
            'name' => $input['name'], 'offer' => $input['offer'], 'terms' => $input['terms'],
            'terms_version' => (string) Str::uuid(), 'face_poisha' => $input['facePoisha'],
            'validity_days' => $input['validityDays'], 'state' => $input['state'],
            'starts_at' => $start->format('Y-m-d H:i:s.v'), 'ends_at' => $end->format('Y-m-d H:i:s.v'),
            'auto_slot' => $input['automatic'] ? 1 : null, 'description' => $input['description'] ?? '',
            'minimum_usd_cents' => $minimum, 'percent_bps' => $input['percentBps'] ?? null,
            'updated_at' => DB::raw('UTC_TIMESTAMP(3)'),
        ];
        try {
            return DB::transaction(function () use ($id, $actor, $input, $fields) {
                $campaign = $id ? Campaign::lookup($id, true) : new Campaign();
                if ($id) {
                    $campaign->checkRevision($input['revision'] ?? null);
                } else {
                    $campaign->id = (string) Str::uuid();
                }
                $ids = array_unique($input['outletIds']);
                $active = DB::table('outlets')->whereIn('id', $ids)->where('active', 1)->where('archived', 0)
                    ->orderBy('id')->sharedLock()->pluck('id');
                if ($active->count() !== count($ids)) {
                    Access::reject(422, 'invalid_outlet', 'Choose active participating branches.');
                }
                $revision = ($campaign->revision ?? 0) + 1;
                $campaign->forceFill($fields + ['revision' => $revision])->save();
                DB::table('campaign_outlets')->where('campaign_id', $campaign->id)->delete();
                DB::table('campaign_outlets')->insert($active->map(fn ($outlet) => [
                    'campaign_id' => $campaign->id, 'outlet_id' => $outlet,
                ])->all());
                Access::audit($actor, $id ? 'campaign.updated' : 'campaign.created', $campaign->id, ['revision' => $revision]);
                return ['id' => $campaign->id, 'revision' => $revision];
            }, 3);
        } catch (UniqueConstraintViolationException) {
            Access::reject(409, 'automatic_campaign_exists', 'Another campaign is selected for automatic issuance.');
        }
    }

    public function transition(string $actor, string $id, string $state): void
    {
        DB::transaction(function () use ($actor, $id, $state) {
            $campaign = Campaign::lookup($id, true);
            $this->checkWindow($state, CarbonImmutable::parse($campaign->ends_at, 'UTC'));
            $campaign->state = $state;
            $campaign->revision++;
            $campaign->updated_at = DB::raw('UTC_TIMESTAMP(3)');
            $campaign->save();
            Access::audit($actor, 'campaign.state', $id, ['state' => $state]);
        });
    }
}
