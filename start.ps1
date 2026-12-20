$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$projectPhp = Join-Path $PSScriptRoot '.tools/php/php.exe'
if (!(Test-Path $projectPhp)) { $projectPhp = (Get-Command php -ErrorAction Stop).Source }
Write-Host 'Archivio personale: http://127.0.0.1:8000 (Ctrl+C per fermare)'
& $projectPhp artisan serve --host=127.0.0.1 --port=8000
