# Builds coach-crm.zip next to the project folder: the source only, without
# node_modules, build output or the local database (run `npm install` after unzipping).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path (Split-Path -Parent $root) "coach-crm.zip"
$stage = Join-Path ([System.IO.Path]::GetTempPath()) ("coach-crm-" + [guid]::NewGuid())
$skip = @("node_modules", ".next", ".data", ".git")

New-Item -ItemType Directory -Path (Join-Path $stage "coach-crm") | Out-Null
Get-ChildItem -LiteralPath $root -Force | Where-Object { $skip -notcontains $_.Name -and $_.Name -notlike "*.tsbuildinfo" } | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stage "coach-crm") -Recurse -Force
}
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }
Compress-Archive -Path (Join-Path $stage "coach-crm") -DestinationPath $out
Remove-Item -LiteralPath $stage -Recurse -Force
$size = [math]::Round((Get-Item -LiteralPath $out).Length / 1KB)
Write-Output "PACKAGED $out ($size KB)"
