<?php

declare(strict_types=1);

use App\Http\Controllers\AdminController;
use App\Http\Controllers\CatalogController;
use App\Http\Controllers\StaffController;
use App\Http\Middleware\CampaignAccess;
use Illuminate\Support\Facades\Route;

Route::prefix('admin')->middleware(CampaignAccess::class.':admin,admin')->group(function (): void {
    Route::get('/client-ip', [AdminController::class, 'clientIp']);
    Route::get('/dashboard', [AdminController::class, 'dashboard']);
    Route::get('/overview', [AdminController::class, 'overview']);
    Route::post('/customers/{id}/name', [AdminController::class, 'rename'])->whereUuid('id');
    foreach (['customers', 'redemptions', 'audit'] as $section) {
        Route::get('/list/'.$section, [CatalogController::class, 'index'])->defaults('section', $section);
    }
});

Route::prefix('admin/users')->middleware(CampaignAccess::class.':staff,admin')->group(function (): void {
    Route::get('/', [StaffController::class, 'index']);
    Route::post('/', [StaffController::class, 'create']);
    Route::post('/lookup', [StaffController::class, 'lookup']);
    Route::post('/{id}/remove', [StaffController::class, 'removeAccount'])->whereUuid('id');
    Route::post('/{id}/manage', [StaffController::class, 'manage'])->whereUuid('id');
    Route::post('/{id}/password', [StaffController::class, 'reset'])->whereUuid('id');
});
