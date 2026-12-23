<?php

declare(strict_types=1);

namespace App\Models;

use App\Services\Auth\Access;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

final class Campaign extends Model
{
    public const STATES = ['draft', 'scheduled', 'active', 'paused', 'ended'];
    public const ISSUING = ['active', 'scheduled'];
    public $incrementing = false;
    public $timestamps = false;
    protected $keyType = 'string';

    public static function lookup(string $id, bool $lock = false): self
    {
        $query = self::query()->whereKey($id);
        return ($lock ? $query->lockForUpdate() : $query)->first()
            ?? Access::reject(404, 'not_found', 'Campaign not found.');
    }

    public static function issuing(): Builder
    {
        return self::query()->whereIn('state', self::ISSUING)
            ->whereRaw('starts_at <= UTC_TIMESTAMP(3) AND ends_at > UTC_TIMESTAMP(3)')
            ->whereExists(fn ($query) => $query->from('campaign_outlets as co')
                ->join('outlets as o', 'o.id', '=', 'co.outlet_id')
                ->whereColumn('co.campaign_id', 'campaigns.id')
                ->where('o.active', 1)->where('o.archived', 0));
    }

    public function checkRevision(?int $revision): void
    {
        if ($revision !== $this->revision) {
            Access::reject(409, 'revision_conflict', 'This campaign changed. Reload it before saving.');
        }
    }
}
