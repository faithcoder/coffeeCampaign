<?php

declare(strict_types=1);

use App\Http\Controllers\BranchController;
use App\Http\Controllers\CatalogController;
use App\Http\Controllers\DirectoryController;
use App\Http\Controllers\RedemptionController;
use App\Http\Controllers\TeamController;
use App\Http\Middleware\CampaignAccess;
use Illuminate\Support\Facades\Route;

Route::prefix('admin')->middleware(CampaignAccess::class.':admin,counter')->group(function (): void {
    Route::get('/list/partners', [CatalogController::class,'index'])->defaults('section', 'partners');
    Route::get('/partner-options', [DirectoryController::class,'options']);
    Route::post('/partners', [DirectoryController::class,'create']);
    Route::get('/partners/{id}', [DirectoryController::class,'show'])->whereUuid('id');
    Route::post('/partners/{id}/directory', [DirectoryController::class,'update'])->whereUuid('id');
    Route::post('/partner-outlets', [DirectoryController::class,'add']);
    Route::post('/partner-outlets/{id}/publish', [DirectoryController::class,'publish'])->whereUuid('id');
    Route::get('/partner-invitations', [TeamController::class,'invitations']);
    Route::post('/partner-invitations', [TeamController::class,'invite']);
    Route::post('/partner-invitations/{id}/{action}', [TeamController::class,'change'])
        ->whereUuid('id')->whereIn('action', ['link','resend','revoke']);
    Route::get('/partner-memberships', [TeamController::class,'members']);
    Route::post('/partner-memberships/{action}', [TeamController::class,'membership'])->whereIn('action', ['manager','remove']);
});
Route::post('/admin/partner-memberships/phone', [TeamController::class, 'phone'])
    ->middleware(CampaignAccess::class.':staff,counter');
Route::middleware(CampaignAccess::class.':branch,counter')->group(function (): void {
    Route::get('/outlets', [BranchController::class,'index']);
    Route::get('/managed-outlets', [BranchController::class,'index']);
    Route::post('/managed-outlets/{id}', [BranchController::class,'save'])->whereUuid('id');
    Route::post('/managed-outlets/{id}/pin', [BranchController::class,'pin'])->whereUuid('id');
    Route::post('/managed-outlets/{id}/phone/request', [BranchController::class,'phone'])->whereUuid('id');
    Route::post('/managed-outlets/{id}/phone/verify', [BranchController::class,'verify'])->whereUuid('id');
    Route::get('/managed-outlets/{id}/standee', [BranchController::class,'standee'])->whereUuid('id');
});
Route::middleware(CampaignAccess::class.':partner,counter')->group(function (): void {
    Route::post('/business/{id}', [DirectoryController::class,'manage'])->whereUuid('id');
    Route::get('/partner/pending', [RedemptionController::class,'pending']);
});
Route::post('/intents', [RedemptionController::class,'create'])->middleware(CampaignAccess::class.':customer,counter');
Route::middleware(CampaignAccess::class.':counter,counter')->group(function (): void {
    Route::get('/intents/{id}', [RedemptionController::class,'status'])->whereUuid('id');
    Route::post('/intents/{id}/confirm', [RedemptionController::class,'confirm'])->whereUuid('id');
    Route::get('/redemptions', [RedemptionController::class,'history']);
});
