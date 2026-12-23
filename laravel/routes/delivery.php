<?php

declare(strict_types=1);

use App\Http\Controllers\CatalogController;
use App\Http\Controllers\DeliveryController;
use App\Http\Controllers\SettingsController;
use App\Http\Middleware\CampaignAccess;
use Illuminate\Support\Facades\Route;

Route::prefix('admin')->middleware(CampaignAccess::class.':admin,delivery')->group(function (): void {
    Route::get('/delivery-settings', [SettingsController::class, 'index']);
    Route::get('/delivery-settings/access', [SettingsController::class, 'access']);
    Route::post('/delivery-settings', [SettingsController::class, 'save']);
    Route::post('/delivery-settings/mode', [SettingsController::class, 'mode']);
    Route::post('/delivery-settings/provider', [SettingsController::class, 'provider']);
    Route::post('/delivery-settings/{action}', [SettingsController::class, 'check'])->whereIn('action', ['check', 'sample']);
    Route::get('/templates', [SettingsController::class, 'templates']);
    Route::post('/templates/{name}/preview', [SettingsController::class, 'preview']);
    Route::post('/templates/{name}', [SettingsController::class, 'edit']);
    Route::get('/list/deliveries', [CatalogController::class, 'index'])->defaults('section', 'deliveries');
    Route::get('/inbox', [DeliveryController::class, 'inbox']);
    Route::get('/deliveries', [DeliveryController::class, 'index']);
    Route::post('/deliveries/process', [DeliveryController::class, 'process']);
    Route::get('/deliveries/{id}/status', [DeliveryController::class, 'status'])->whereUuid('id');
    Route::get('/deliveries/{id}/attempts', [DeliveryController::class, 'attempts'])->whereUuid('id');
    Route::post('/deliveries/{id}/resend', [DeliveryController::class, 'resend'])->whereUuid('id');
    Route::post('/deliveries/{id}/confirm-receipt', [DeliveryController::class, 'confirm'])->whereUuid('id');
});
