<?php

declare(strict_types=1);

use App\Http\Controllers\CatalogController;
use App\Http\Controllers\ReceiptController;
use App\Http\Controllers\PayoutController;
use App\Http\Controllers\StatementController;
use App\Http\Middleware\CampaignAccess;
use Illuminate\Support\Facades\Route;

Route::middleware(CampaignAccess::class.':counter,finance')->group(function (): void {
    Route::get('/redemptions/{id}/receipt-status', [ReceiptController::class, 'status'])->whereUuid('id');
    Route::post('/redemptions/{id}/receipts', [ReceiptController::class, 'submit'])->whereUuid('id')->name('finance.receipt');
    Route::get('/receipts/{id}', [ReceiptController::class, 'image'])->whereUuid('id');
});

Route::middleware(CampaignAccess::class.':own,finance')->group(function (): void {
    Route::get('/history', [StatementController::class, 'index']);
    Route::get('/history/export', [StatementController::class, 'export']);
    Route::get('/history/{id}/receipt-link', [StatementController::class, 'visit'])->whereUuid('id');
});

Route::prefix('admin')->middleware(CampaignAccess::class.':admin,finance')->group(function (): void {
    foreach (['receipts', 'payouts'] as $section) {
        Route::get('/list/'.$section, [CatalogController::class, 'index'])->defaults('section', $section);
    }
    Route::get('/redemption-options', [StatementController::class, 'options']);
    Route::get('/reports', [StatementController::class, 'reports']);
    Route::get('/receipts/{id}/image', [ReceiptController::class, 'image'])->whereUuid('id');
    Route::post('/receipts/{id}/review', [ReceiptController::class, 'review'])->whereUuid('id');
    Route::get('/payout-eligible', [PayoutController::class, 'eligible']);
    Route::post('/payouts', [PayoutController::class, 'reserve']);
    Route::post('/payouts/{id}/action', [PayoutController::class, 'action'])->whereUuid('id');
    Route::get('/payouts/{id}/proof', [PayoutController::class, 'proof'])->whereUuid('id');
    Route::post('/payouts/{id}/payment', [PayoutController::class, 'payment'])->whereUuid('id')->name('finance.payment');
    Route::post('/redemptions/{id}/adjustments', [PayoutController::class, 'adjust'])->whereUuid('id');
});
