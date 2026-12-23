<?php

declare(strict_types=1);

namespace App\Services\Finance;

use App\Services\Auth\Access;
use App\Services\PrivateImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

final class Evidence
{
    public function store(string $folder, UploadedFile $image, callable $write): string
    {
        $id = (string) Str::uuid();
        $name = $id.'.jpg';
        $disk = Storage::disk('local');
        $disk->put("$folder/$name", PrivateImage::jpeg($image), 'private');
        try {
            DB::transaction(fn () => $write($id, $name), 3);
        } catch (Throwable $error) {
            // A lost commit acknowledgement must never erase committed evidence.
            $table = $folder === 'proofs' ? 'payment_proofs' : 'receipts';
            if (!DB::table($table)->useWritePdo()->where('filename', $name)->exists()) {
                $disk->delete("$folder/$name");
            }
            throw $error;
        }
        return $id;
    }

    public function read(string $folder, ?string $name): StreamedResponse
    {
        $disk = Storage::disk('local');
        if (!$name || !preg_match('/^[a-f0-9-]{36}\.jpg$/D', $name) || !$disk->exists("$folder/$name")) {
            Access::reject(404, 'not_found', 'Evidence unavailable.');
        }
        return $disk->response("$folder/$name", $name, [
            'Content-Type' => 'image/jpeg', 'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }
}
