<?php

use App\Http\Controllers\ArchiveController;
use Illuminate\Support\Facades\Route;

Route::view('/', 'app');
Route::get('/api/archive', [ArchiveController::class, 'index']);
Route::get('/documents/{id}/download', [ArchiveController::class, 'download'])->whereNumber('id');
Route::get('/documents/{id}/preview', [ArchiveController::class, 'preview'])->whereNumber('id');
Route::post('/api/backup', [ArchiveController::class, 'backup']);
Route::post('/api/{resource}', [ArchiveController::class, 'store'])->whereIn('resource', ['documents', 'health', 'appointments', 'transactions']);
Route::post('/api/{resource}/{id}', [ArchiveController::class, 'update'])->whereIn('resource', ['documents', 'health', 'appointments', 'transactions'])->whereNumber('id');
Route::delete('/api/{resource}/{id}', [ArchiveController::class, 'destroy'])->whereIn('resource', ['documents', 'health', 'appointments', 'transactions'])->whereNumber('id');
