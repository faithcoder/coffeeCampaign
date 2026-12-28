<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

final class DeliverySetting extends Model
{
    protected $primaryKey = 'channel';
    protected $keyType = 'string';
    protected $hidden = ['encrypted_secret'];
    public $incrementing = false;
    public $timestamps = false;
}
