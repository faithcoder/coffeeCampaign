<?php

declare(strict_types=1);

namespace App\Services\Counter;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Auth\Challenges;
use Endroid\QrCode\ErrorCorrectionLevel;
use Endroid\QrCode\QrCode;
use Endroid\QrCode\Writer\PngWriter;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class BranchSettings
{
    public function __construct(
        private Branches $branches,
        private BranchPin $pins,
        private Challenges $challenges,
        private TestOutbox $outbox
    ) {
    }

    public function edit(CampaignUser $actor, string $id, array $data): void
    {
        DB::transaction(function () use ($actor, $id, $data) {
            $branch = $this->branches->lookup($actor, $id, true);
            if ($branch->revision !== $data['revision']) {
                Access::reject(409, 'revision_conflict', 'This branch changed. Reload it before saving.');
            }
            $fields = array_intersect_key($data, array_flip(['name','address','active']));
            foreach (['latitude' => 'latitude','longitude' => 'longitude','opensAt' => 'opens_at','closesAt' => 'closes_at'] as $key => $column) {
                if (array_key_exists($key, $data)) {
                    $fields[$column] = $data[$key];
                }
            }
            DB::table('outlets')->where('id', $id)->increment('revision', 1, $fields);
            Access::audit($actor->id, 'outlet.updated', $id, ['active' => $data['active']]);
        });
    }

    private function recent(CampaignUser $actor, string $id): void
    {
        if (!$actor->recent) {
            Access::reject(403, 'reauthenticate', 'Sign in again before changing branch security settings.');
        }
        $this->branches->lookup($actor, $id);
    }

    public function rotate(CampaignUser $actor, string $id, #[\SensitiveParameter] string $pin): void
    {
        $this->recent($actor, $id);
        Access::limit('pin:rotation:'.$actor->id, 10, 3600);
        $encoded = $this->pins->encode($pin);
        DB::transaction(function () use ($actor, $id, $encoded) {
            $this->branches->lookup($actor, $id, true);
            DB::table('outlets')->where('id', $id)->increment('revision', 1, ['pin_hash' => $encoded]);
            Access::audit($actor->id, 'outlet.pin_rotated', $id);
        });
    }

    public function requestPhone(CampaignUser $actor, string $id, string $phone, string $ip): string
    {
        $this->recent($actor, $id);
        Access::limit('outlet-phone:branch:'.$id, 1, 60);
        Access::limit('outlet-phone:user:'.$actor->id, 6, 3600);
        Access::limit('outlet-phone:ip:'.$ip, 20);
        return DB::transaction(function () use ($actor, $id, $phone) {
            $branch = $this->branches->lookup($actor, $id, true);
            $challenge = (string)Str::uuid();
            $code = (string)random_int(100000, 999999);
            DB::table('outlets')->where('id', $id)->increment('contact_version');
            DB::table('outlet_phone_challenges')->insert([
                'id' => $challenge, 'outlet_id' => $id, 'user_id' => $actor->id, 'phone' => $phone,
                'contact_version' => $branch->contact_version + 1, 'digest' => $this->challenges->digest($challenge, $code),
                'expires_at' => DB::raw('UTC_TIMESTAMP(3) + INTERVAL 5 MINUTE'),
            ]);
            $this->outbox->message('outlet-phone:'.$challenge, 'verify_shop_phone', $phone, compact('code'));
            return $challenge;
        });
    }

    public function verify(CampaignUser $actor, string $id, string $challenge, string $code): void
    {
        $this->recent($actor, $id);
        Access::limit('outlet-phone:verify:'.$actor->id, 20);
        $ok = DB::transaction(function () use ($actor, $id, $challenge, $code) {
            $branch = $this->branches->lookup($actor, $id, true);
            $record = DB::table('outlet_phone_challenges')->where([
                'id' => $challenge,'user_id' => $actor->id,'outlet_id' => $id,'contact_version' => $branch->contact_version,
            ])->whereNull('consumed_at')->where('attempts', '<', 5)->whereRaw('expires_at>UTC_TIMESTAMP(3)')->lockForUpdate()->first();
            if (!$record) {
                return false;
            }
            $query = DB::table('outlet_phone_challenges')->where('id', $challenge);
            $query->increment('attempts');
            if (!hash_equals($record->digest, $this->challenges->digest($record->id, $code))) {
                return false;
            }
            $query->update(['consumed_at' => DB::raw('UTC_TIMESTAMP(3)')]);
            DB::table('outlets')->where('id', $id)->increment('revision', 1, ['phone' => $record->phone,'phone_verified' => 1]);
            Access::audit($actor->id, 'outlet.phone_verified', $id);
            return true;
        });
        if (!$ok) {
            Access::reject(401, 'invalid_otp', 'Invalid, expired or superseded code.');
        }
    }

    public function standee(CampaignUser $actor, string $id): array
    {
        $branch = $this->branches->lookup($actor, $id);
        $origin = rtrim(config('app.url'), '/');
        if (!filter_var($origin, FILTER_VALIDATE_URL) || !in_array(parse_url($origin, PHP_URL_SCHEME), ['http','https'], true)) {
            Access::reject(503, 'not_configured', 'Set a valid application URL.');
        }
        $url = $origin.'/r/'.rawurlencode($branch->code);
        $qr = new QrCode(data:$url, errorCorrectionLevel:ErrorCorrectionLevel::Medium, size:280, margin:40);
        return [
            'name' => $branch->name,'partnerName' => DB::table('partners')->where('id', $branch->partner_id)->value('name'),
            'address' => $branch->address, 'code' => $branch->code, 'active' => (bool)$branch->active,
            'url' => $url, 'qr' => (new PngWriter())->write($qr)->getDataUri(),
        ];
    }
}
