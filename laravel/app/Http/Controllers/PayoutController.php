<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Auth\Access;
use App\Services\Finance\Evidence;
use App\Services\Finance\Payouts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class PayoutController
{
    public function __construct(private Payouts $payouts)
    {
    }

    private function fields(Request $request, array $rules): array
    {
        $rules['reason'] = 'required|string|min:3|max:255';
        if (array_diff_key($request->all(), $rules)) {
            Access::reject(422, 'invalid_fields', 'Unexpected payment fields.');
        }
        return $request->validate($rules);
    }

    public function eligible(): JsonResponse
    {
        return response()->json($this->payouts->eligible());
    }

    public function reserve(Request $request): JsonResponse
    {
        $data = $request->validate([
            'partnerId' => 'required|uuid', 'redemptionIds' => 'required|array|list|min:1|max:200',
            'redemptionIds.*' => 'required|uuid',
        ]);
        $id = $this->payouts->reserve($request->user()->id, $data['partnerId'], $data['redemptionIds']);
        return response()->json(compact('id'), 201);
    }

    public function action(Request $request, string $id): JsonResponse
    {
        $data = $this->fields($request, ['action' => 'required|in:approve,cancel']);
        $this->payouts->change($request->user()->id, $id, $data);
        return response()->json(['status' => 'recorded', 'mode' => 'test']);
    }

    public function proof(Request $request, Evidence $files, string $id): StreamedResponse
    {
        $name = DB::table('payment_proofs')->where('batch_id', $id)->value('filename');
        $response = $files->read('proofs', $name);
        Access::audit($request->user()->id, 'payout.proof_viewed', $id);
        return $response;
    }

    public function payment(Request $request, string $id): JsonResponse
    {
        $data = $this->fields($request, [
            'method' => 'required|string|max:120', 'reference' => 'required|string|max:255',
            'transferDate' => 'required|date_format:Y-m-d', 'confirmed' => 'required|in:yes',
            'proof' => 'required|file|max:10240',
        ]);
        $this->payouts->pay($request->user()->id, $id, $data, $data['proof']);
        return response()->json(['status' => 'recorded', 'mode' => 'test']);
    }

    public function adjust(Request $request, string $id): JsonResponse
    {
        $data = $this->fields($request, ['key' => 'required|uuid', 'delta' => 'required|integer:strict|between:-999999999,999999999|not_in:0']);
        $this->payouts->adjust($request->user()->id, $id, $data);
        return response()->json(['status' => 'recorded', 'mode' => 'test'], 201);
    }
}
