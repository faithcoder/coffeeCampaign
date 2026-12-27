<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Auth\Access;
use App\Services\Campaigns\Banners;
use App\Services\Campaigns\Catalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class CatalogController
{
    public function index(Request $request, Catalog $catalog, string $section): JsonResponse
    {
        $params = $request->validate([
            'customer' => 'sometimes|uuid','page' => 'sometimes|integer|between:1,1000000','q' => 'nullable|string|max:150','status' => 'nullable|string|max:32',
        ]);
        return response()->json($catalog->admin($section, $params));
    }

    public function vouchers(Request $request, Catalog $catalog): JsonResponse
    {
        return response()->json($catalog->owned($request->user()->id));
    }

    public function upload(Request $request, Banners $banners, string $id): JsonResponse
    {
        $data = $request->validate(['revision' => 'required|integer|min:1', 'banner' => 'required|file|max:10240']);
        $revision = $banners->upload($request->user()->id, $id, (int)$data['revision'], $data['banner']);
        return response()->json(['revision' => $revision]);
    }

    public function banner(Request $request, string $id): StreamedResponse
    {
        $name = DB::table('vouchers as v')->join('campaigns as c', 'c.id', '=', 'v.campaign_id')
            ->where('v.user_id', $request->user()->id)->where('v.id', $id)->value('c.banner_file');
        $disk = Storage::disk('local');
        if (!$name || !preg_match('/^[a-f0-9-]{36}\.jpg$/D', $name) || !$disk->exists('banners/'.$name)) {
            Access::reject(404, 'missing', 'Banner unavailable.');
        }
        return $disk->response('banners/'.$name, null, ['Content-Type' => 'image/jpeg']);
    }
}
