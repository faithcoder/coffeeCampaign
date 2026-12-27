<?php

declare(strict_types=1);

use App\Http\Controllers\AuthController;
use App\Http\Controllers\ContactController;
use App\Http\Middleware\CampaignTest;
use App\Http\Controllers\ProbeController;
use App\Http\Controllers\CampaignController;
use App\Http\Controllers\CatalogController;
use App\Http\Controllers\InvoiceController;
use App\Http\Controllers\ManualVoucherController;
use App\Http\Middleware\CampaignAccess;
use Illuminate\Support\Facades\Route;

Route::get('/health', [ProbeController::class, 'health']);
Route::get('/ready', [ProbeController::class, 'ready']);

Route::middleware(CampaignTest::class)->group(function (): void {
    Route::post('/auth/request', [AuthController::class, 'issue']);
    Route::post('/auth/verify', [AuthController::class, 'verify']);
    Route::post('/auth/password', [AuthController::class, 'password']);
    Route::match(['get','post'], '/auth/local-admin', [AuthController::class, 'demo']);
    Route::get('/me', [AuthController::class, 'me']);
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/contacts', [ContactController::class, 'index']);
    Route::post('/contacts/phone/request', [ContactController::class, 'issue']);
    Route::post('/contacts/phone/verify', [ContactController::class, 'verify']);
});

Route::middleware(CampaignTest::class)->group(function (): void {
    Route::post('/integrations/upmind/v2/vouchers', [InvoiceController::class, 'receive'])->name('invoice.paid');
    Route::post('/integrations/upmind/vouchers', [InvoiceController::class, 'receive'])->name('invoice.receive');

    Route::middleware(CampaignAccess::class.':own')->group(function (): void {
        Route::get('/vouchers', [CatalogController::class,'vouchers']);
        Route::get('/vouchers/{id}/banner', [CatalogController::class,'banner'])->whereUuid('id');
    });

    Route::prefix('admin')->middleware(CampaignAccess::class.':admin')->group(function (): void {
        Route::get('/list/{section}', [CatalogController::class,'index'])->whereIn('section', ['campaigns','requests','vouchers']);
        Route::get('/partner-outlets', [CampaignController::class,'branches']);
        Route::get('/campaigns/{id}', [CampaignController::class,'show'])->whereUuid('id');
        Route::post('/campaigns/{id?}', [CampaignController::class,'save'])->whereUuid('id');
        Route::post('/campaigns/{id}/state', [CampaignController::class,'state'])->whereUuid('id');
        Route::post('/campaigns/{id}/banner', [CatalogController::class,'upload'])->whereUuid('id')->name('campaign.banner');
        Route::get('/issue-options', [CampaignController::class,'options']);
        Route::get('/integrations', [InvoiceController::class,'activity']);
        Route::post('/requests/{id}/decision', [InvoiceController::class,'decide'])->whereUuid('id');
        Route::post('/vouchers/check-invoice', [ManualVoucherController::class,'check']);
    });

    Route::prefix('admin')->middleware(CampaignAccess::class.':issue')->group(function (): void {
        Route::post('/requests/approve', [InvoiceController::class,'approveBatch']);
        Route::post('/vouchers/issue', [ManualVoucherController::class,'customer']);
        if (!app()->environment('enhance', 'production')) {
            Route::post('/vouchers', [ManualVoucherController::class,'grant']);
        }
        Route::post('/vouchers/{id}/resend', [InvoiceController::class, 'resend'])->whereUuid('id');
        Route::post('/vouchers/{id}/action', [ManualVoucherController::class,'change'])->whereUuid('id');
    });
});

Route::middleware(CampaignTest::class)->group(__DIR__.'/counter.php');
Route::middleware(CampaignTest::class)->group(__DIR__.'/finance.php');
Route::middleware(CampaignTest::class)->group(__DIR__.'/delivery.php');
Route::middleware(CampaignTest::class)->group(__DIR__.'/admin.php');
