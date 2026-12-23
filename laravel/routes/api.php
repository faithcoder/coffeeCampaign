<?php

declare(strict_types=1);

use App\Http\Controllers\AuthController;
use App\Http\Controllers\ContactController;
use App\Http\Middleware\CampaignTest;
use App\Http\Controllers\ProbeController;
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
