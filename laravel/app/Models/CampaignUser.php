<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class CampaignUser extends Model
{
    public array $directoryBranches = [];

    public function outletIds(): Builder
    {
        $query = DB::table('memberships')->where('user_id', $this->id)->select('outlet_id');
        if ($this->directoryBranches) {
            $query->union(DB::table('outlets')->whereIn('id', $this->directoryBranches)->select('id'));
        }
        return $query;
    }

    protected $table = 'users';
    protected $keyType = 'string';
    public $incrementing = false;
    public $timestamps = false;
}
