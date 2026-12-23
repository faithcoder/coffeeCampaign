<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Counter\Branches;
use App\Services\Counter\Directory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class DirectoryController
{
    private const CONTACT = [
        'name' => 'required|string|max:120','admin_name' => 'nullable|string|max:120',
        'admin_email' => 'nullable|string|email:filter|max:254',
        'admin_phone' => ['nullable','string','regex:/^\+?\d[\d ()-]{4,22}\d$/D'],
    ];
    private const BRANCH = self::CONTACT + [
        'address' => 'required|string|min:3|max:500','pin' => 'nullable|string|max:128','publish' => 'sometimes|in:yes,no',
    ];

    public function __construct(private Directory $directory)
    {
    }

    public function options(): JsonResponse
    {
        return response()->json(DB::table('partners')->where('archived', 0)->orderBy('name')->orderBy('id')->get(['id','name']));
    }

    public function show(string $id): JsonResponse
    {
        $partner = $this->directory->partner($id);
        $partner->branches = DB::table('outlets')->where(['partner_id' => $id,'archived' => 0])->orderBy('name')->orderBy('id')
            ->get(['id','name','address','code','active','admin_name','admin_email','admin_phone']);
        return response()->json($partner);
    }

    public function create(Request $request): JsonResponse
    {
        $data = $request->validate(self::CONTACT + ['branch' => 'sometimes|array']);
        if (isset($data['branch'])) {
            $data['branch'] = validator($data['branch'], self::BRANCH)->validate();
        }
        return response()->json($this->directory->create($request->user()->id, $data), 201);
    }

    public function add(Request $request): JsonResponse
    {
        $data = $request->validate(self::BRANCH + ['partnerId' => 'required|uuid']);
        return response()->json($this->directory->create($request->user()->id, $data), 201);
    }

    public function publish(Request $request, Branches $branches, string $id): JsonResponse
    {
        return response()->json($branches->publish($request->user()->id, $id));
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $edit = $request->input('action') === 'edit' ? self::CONTACT + ['address' => 'sometimes|string|min:3|max:500'] : [];
        $data = $request->validate(['action' => 'required|in:edit,remove','branchId' => 'sometimes|uuid'] + $edit);
        $this->directory->update($request->user()->id, $id, $data);
        return response()->json(['status' => 'saved']);
    }

    public function manage(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'action' => 'required|in:rename,branch','name' => 'required|string|max:120',
            'previous' => 'required_if:action,rename|string|max:120','address' => 'required_if:action,branch|string|min:3|max:500',
        ]);
        $this->directory->manage($request->user()->id, $id, $data);
        return response()->json(['status' => 'saved']);
    }
}
