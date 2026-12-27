<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Campaigns\InvoiceIntake;
use App\Services\Campaigns\ManualVouchers;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class ManualVoucherController
{
    private const INVOICE = [
        'email' => 'required|string|email:filter|max:254',
        'invoiceNumber' => ['required','string',InvoiceIntake::NUMBER],
    ];

    public function __construct(private ManualVouchers $vouchers)
    {
    }

    public function check(Request $request): JsonResponse
    {
        $data = $request->validate(self::INVOICE);
        $pending = DB::table('invoice_requests')->where([
            'invoice_number' => $data['invoiceNumber'], 'email_key' => strtolower($data['email']), 'state' => 'pending_review',
        ])->first();
        if ($pending && ($pending->reason === 'customer_sync' || isset($pending->paid_usd_cents))) {
            return response()->json(['requestId' => $pending->id, 'message' => 'This invoice is waiting for approval.']);
        }
        DB::transaction(fn () => $this->vouchers->paid($data['invoiceNumber'], strtolower($data['email'])));
        return response()->json(['message' => 'Upmind payment recorded for this customer. No voucher issued yet.']);
    }

    public function customer(Request $request): JsonResponse
    {
        $data = $request->validate(self::INVOICE + [
            'name' => 'nullable|string|max:120', 'phone' => 'required|string|max:30',
            'exceptionReason' => 'sometimes|string|min:3|max:255', 'customInvoice' => 'sometimes|boolean:strict',
            'campaignId' => 'required|uuid','sendSms' => 'sometimes|boolean:strict','confirmed' => 'required|boolean:strict|accepted',
        ]);
        return response()->json($this->vouchers->customer($request->user(), $data), 201);
    }

    public function grant(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => self::INVOICE['email'],'campaignId' => 'required|uuid',
            'reference' => ['required','string','regex:/^[A-Za-z0-9_-]{3,48}$/D'],'reason' => 'required|string|min:3|max:255',
        ]);
        return response()->json($this->vouchers->grant($request->user()->id, $data));
    }

    public function change(Request $request, string $id): JsonResponse
    {
        $data = $request->validate(['action' => 'required|in:revoke,expire','reason' => 'required|string|min:3|max:255']);
        $state = $this->vouchers->change($request->user()->id, $id, $data['action'], $data['reason']);
        return response()->json(['message' => "Voucher $state."]);
    }
}
