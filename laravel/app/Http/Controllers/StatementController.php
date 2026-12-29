<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Auth\Access;
use App\Services\Campaigns\Catalog;
use App\Services\Finance\StatementCsv;
use App\Services\Finance\Statements;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

final class StatementController
{
    public function __construct(private Statements $statements)
    {
    }

    private function filters(Request $request): array
    {
        $amount = ['sometimes', 'regex:/^\d{1,9}(?:\.\d{1,2})?$/D'];
        return $request->validate([
            'page' => 'sometimes|integer|between:1,100000', 'size' => 'sometimes|in:10,20,50',
            'sort' => 'sometimes|in:date,bill,discount,partner', 'direction' => 'sometimes|in:asc,desc',
            'search' => 'nullable|string|max:254', 'partner' => 'nullable|string|max:120',
            'branch' => 'nullable|string|max:120', 'campaign' => 'nullable|string|max:120',
            'partnerId' => 'sometimes|uuid', 'branchId' => 'sometimes|uuid', 'campaignId' => 'sometimes|uuid',
            'from' => 'sometimes|date_format:Y-m-d', 'to' => 'sometimes|date_format:Y-m-d',
            'minBill' => $amount, 'maxBill' => $amount, 'billBand' => 'sometimes|in:all,below500,equal500,above500',
            'receipt' => 'sometimes|in:all,missing,submitted,approved,disputed,rejected,resubmission_required',
            'payout' => 'sometimes|in:all,unallocated,reserved,approved,paid',
        ]);
    }

    public function options(): JsonResponse
    {
        // Archived entries remain selectable for historical reporting.
        return response()->json([
            'partners' => DB::table('partners')->orderBy('name')->get(['id', 'name']),
            'branches' => DB::table('outlets')->orderBy('name')->get(['id', 'name', 'code', 'partner_id']),
            'campaigns' => DB::table('campaigns')->orderBy('name')->get(['id', 'name']),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $filters = $this->filters($request);
        $actor = $request->user();
        $page = (int) ($filters['page'] ?? 1);
        $pageSize = (int) ($filters['size'] ?? 20);
        $query = $this->statements->query($actor, $filters);
        $totals = $this->statements->totals(clone $query, $actor)->selectRaw('COUNT(*) AS total')->first();
        $total = $totals->total;
        $items = $this->statements->details($query, $actor, $filters)->forPage($page, $pageSize)
            ->get()->map(fn ($row) => Catalog::dates((array) $row));
        return response()->json(compact('items', 'totals', 'total', 'page', 'pageSize'));
    }

    public function visit(Request $request, string $id): JsonResponse
    {
        $actor = $request->user();
        $row = $this->statements->details($this->statements->query($actor, []), $actor, [])->where('r.id', $id)->first()
            ?? Access::reject(404, 'not_found', 'This visit is unavailable for your account.');
        return response()->json(Catalog::dates((array) $row));
    }

    public function reports(Request $request): JsonResponse
    {
        $actor = $request->user();
        $query = $this->statements->query($actor, $this->filters($request));
        return response()->json($this->statements->totals($query, $actor)->addSelect('p.id', 'p.name')
            ->groupBy('p.id', 'p.name')->orderBy('p.name')->orderBy('p.id')->get());
    }

    public function export(Request $request): Response
    {
        $actor = $request->user();
        $filters = $this->filters($request);
        $query = $this->statements->query($actor, $filters);
        $items = $this->statements->details($query, $actor, $filters)->limit(5001)->get();
        if ($items->count() > 5000) {
            Access::reject(422, 'narrow_export', 'Narrow the filters to export at most 5,000 rows.');
        }
        unset($filters['search']);
        Access::audit($actor->id, 'history.exported', 'csv', ['rows' => $items->count(), 'filters' => $filters]);
        return response(StatementCsv::render($items, $actor->role), 200, [
            'Content-Type' => 'text/csv; charset=UTF-8', 'Content-Disposition' => 'attachment; filename="voucher-history.csv"',
        ]);
    }
}
