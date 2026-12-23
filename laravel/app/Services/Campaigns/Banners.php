<?php

declare(strict_types=1);

namespace App\Services\Campaigns;

use App\Models\Campaign;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use App\Services\Auth\Access;
use Throwable;

final class Banners
{
    private function jpeg(UploadedFile $upload): string
    {
        if (!extension_loaded('gd')) {
            Access::reject(503, 'not_configured', 'Banner processing requires GD.');
        }
        $info = @getimagesize($upload->getPathname());
        if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)
            || min($info[0], $info[1]) < 100 || $info[0] * $info[1] > 25000000) {
            Access::reject(422, 'invalid_image', 'Choose a JPEG, PNG or WebP between 100 × 100 and 25 megapixels.');
        }
        $image = @imagecreatefromstring($upload->get());
        if (!$image) {
            Access::reject(422, 'invalid_image', 'Choose a valid image.');
        }
        if ($info[2] === IMAGETYPE_JPEG && function_exists('exif_read_data')) {
            $orientation = @exif_read_data($upload->getPathname())['Orientation'] ?? 1;
            if (in_array($orientation, [2,4,5,7], true)) {
                imageflip($image, IMG_FLIP_HORIZONTAL);
            }
            $rotation = match ($orientation) {
                3,4 => 180, 5,8 => 90, 6,7 => -90, default => 0,
            };
            if ($rotation) {
                $image = imagerotate($image, $rotation, 0);
            }
        }
        $scale = min(1, 2400 / max(imagesx($image), imagesy($image)));
        $output = imagecreatetruecolor(max(1, (int)round(imagesx($image) * $scale)), max(1, (int)round(imagesy($image) * $scale)));
        imagecopyresampled($output, $image, 0, 0, 0, 0, imagesx($output), imagesy($output), imagesx($image), imagesy($image));
        ob_start();
        try {
            imagejpeg($output, null, 85);
            return ob_get_contents();
        } finally {
            ob_end_clean();
        }
    }

    public function upload(string $actor, string $id, int $revision, UploadedFile $upload): int
    {
        $name = Str::uuid().'.jpg';
        $disk = Storage::disk('local');
        $disk->put('banners/'.$name, $this->jpeg($upload), 'private');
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
