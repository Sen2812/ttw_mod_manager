# Build ttw_campaign_helpers.pack from src/ (requires RPFM CLI + WH3 schema).

$ErrorActionPreference = "Stop"

$schema = "$env:APPDATA\FrodoWazEre\rpfm\config\schemas\schema_wh3.ron"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $root "src"
$pack = Join-Path $root "ttw_campaign_helpers.pack"
$rpfm = $env:TTW_RPFM_CLI
if (-not $rpfm) {
  $fromPath = Get-Command rpfm_cli -ErrorAction SilentlyContinue
  if ($fromPath) { $rpfm = $fromPath.Source }
}
if (-not $rpfm) {
  foreach ($candidate in @(
    "D:\Life\rpfm\rpfm_cli.exe",
    "$env:LOCALAPPDATA\rpfm\rpfm_cli.exe",
    "C:\Program Files\rpfm\rpfm_cli.exe"
  )) {
    if (Test-Path $candidate) { $rpfm = $candidate; break }
  }
}

if (-not $rpfm -or -not (Test-Path $rpfm)) {
  throw "RPFM CLI not found. Install RPFM, add rpfm_cli to PATH, or set TTW_RPFM_CLI."
}
if (-not (Test-Path $schema)) { throw "WH3 schema not found: $schema" }
if (-not (Test-Path $src)) { throw "Source folder missing: $src" }

Remove-Item $pack -ErrorAction SilentlyContinue
& $rpfm --game warhammer_3 pack create --pack-path $pack
& $rpfm --game warhammer_3 pack add --pack-path $pack --tsv-to-binary $schema --folder-path "$src;/"

Write-Host "Built: $pack"
