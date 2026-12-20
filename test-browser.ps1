$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$projectPhp = Join-Path $PSScriptRoot '.tools/php/php.exe'
if (!(Test-Path $projectPhp)) { $projectPhp = (Get-Command php -ErrorAction Stop).Source }
if (Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue) { throw 'La porta 8001 e gia occupata.' }
New-Item -ItemType Directory -Force .tools | Out-Null
$testDatabase = Join-Path $PSScriptRoot '.tools/e2e.sqlite'
if (!(Test-Path $testDatabase)) { New-Item -ItemType File $testDatabase | Out-Null }
$previousDatabase = $env:DB_DATABASE
try {
    $env:DB_DATABASE = $testDatabase
    & $projectPhp artisan migrate --force
    if ($LASTEXITCODE -ne 0) { throw 'Migrazioni di prova non riuscite.' }
    $testRouter = Join-Path $PSScriptRoot 'vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php'
    $testPublic = Join-Path $PSScriptRoot 'public'
    $testServer = Start-Process -FilePath $projectPhp -ArgumentList '-S', '127.0.0.1:8001', ('"' + $testRouter + '"') -WorkingDirectory $testPublic -WindowStyle Hidden -PassThru
    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try { $response = Invoke-WebRequest 'http://127.0.0.1:8001/api/archive' -UseBasicParsing; if ($response.StatusCode -eq 200) { $ready = $true; break } } catch { Start-Sleep -Milliseconds 200 }
    }
    if (!$ready) { throw 'Server di prova non disponibile.' }
    & npm.cmd run test:e2e
    if ($LASTEXITCODE -ne 0) { throw 'Test browser non superati.' }
} finally {
    if ($testServer -and !$testServer.HasExited) { Stop-Process -Id $testServer.Id }
    $env:DB_DATABASE = $previousDatabase
}
