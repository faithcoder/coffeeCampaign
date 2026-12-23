<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Services\Campaigns\CampaignEditor;
use App\Services\Campaigns\Catalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

final class CampaignController
{
    public function show(string $id): JsonResponse
    {
        $data = Catalog::dates(Campaign::lookup($id)->toArray());
        $data['outletIds'] = DB::table('campaign_outlets')->where('campaign_id', $id)->pluck('outlet_id');
        return response()->json($data);
    }

    public function save(Request $request, CampaignEditor $editor, ?string $id = null): JsonResponse
    {
        $date = ['required', 'string', 'date', 'regex:/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?Z$/D'];
        $data = $request->validate([
            'name' => 'required|string|max:120', 'description' => 'nullable|string|max:1000',
            'offer' => 'required|string|max:255', 'terms' => 'required|string|max:10000',
            'facePoisha' => 'required|integer:strict|between:1,100000000',
            'minimumUsdCents' => 'sometimes|integer:strict|between:1500,100000000',
            'percentBps' => 'nullable|integer:strict|between:1,10000',
            'validityDays' => 'required|integer:strict|between:1,365',
            'startsAt' => $date, 'endsAt' => $date, 'state' => ['required', Rule::in(Campaign::STATES)],
            'automatic' => 'required|boolean:strict', 'revision' => 'sometimes|integer:strict|min:1',
            'outletIds' => 'required|array|list|min:1|max:500', 'outletIds.*' => 'uuid',
        ]);
        return response()->json($editor->save($request->user()->id, $data, $id), $id ? 200 : 201);
    }

    public function state(Request $request, CampaignEditor $editor, string $id): JsonResponse
    {
        $state = $request->validate(['state' => ['required', Rule::in(Campaign::STATES)]])['state'];
        $editor->transition($request->user()->id, $id, $state);
        return response()->json(['status' => $state]);
    }

    public function options(): JsonResponse
    {
        return response()->json(Campaign::issuing()->orderBy('name')->get(['id','name','face_poisha','validity_days']));
    }

    public function branches(): JsonResponse
    {
        return response()->json(DB::table('outlets as o')->join('partners as p', 'p.id', '=', 'o.partner_id')
            ->where('o.archived', 0)->orderBy('p.name')->orderBy('o.name')
            ->get(['o.id','o.name','o.address','o.code','o.active','o.partner_id','p.name as partner_name']));
    }
}
