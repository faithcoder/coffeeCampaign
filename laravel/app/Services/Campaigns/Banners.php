<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Models\Campaign;
use App\Services\PrivateImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use App\Services\Auth\Access;
use Throwable;

final class Banners
{
    public function upload(string $actor, string $id, int $revision, UploadedFile $upload): int
    {
        $name = Str::uuid().'.jpg';
        $disk = Storage::disk('local');
        $disk->put('banners/'.$name, PrivateImage::jpeg($upload), 'private');
        try {
            DB::transaction(function () use ($actor, $id, $revision, $name) {
                $campaign = Campaign::lookup($id, true);
                $campaign->checkRevision($revision);
                $campaign->banner_file = $name;
                $campaign->revision++;
                $campaign->save();
                Access::audit($actor, 'campaign.banner', $id, ['revision' => $revision + 1]);
            });
        } catch (Throwable $error) {
            $disk->delete('banners/'.$name);
            throw $error;
        }
        return $revision + 1;
    }
}
