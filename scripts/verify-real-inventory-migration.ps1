param(
  [string]$SourceDataDir = $(if ($env:CONTENTFLOW_DATA_DIR) { $env:CONTENTFLOW_DATA_DIR } else { "E:\Projects\contentflow-data" })
)

$ErrorActionPreference = "Stop"
$projectDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$root = Join-Path ([System.IO.Path]::GetTempPath()) ("contentflow-inventory-verification-" + [guid]::NewGuid().ToString("N"))

try {
  New-Item -ItemType Directory -Force -Path $root | Out-Null
  foreach ($name in @("videos.json", "topics.json", "scripts.json")) {
    Copy-Item -LiteralPath (Join-Path $SourceDataDir $name) -Destination (Join-Path $root $name) -Force
  }
  $sourceScripts = Join-Path $SourceDataDir "scripts"
  if (Test-Path -LiteralPath $sourceScripts) {
    Copy-Item -LiteralPath $sourceScripts -Destination (Join-Path $root "scripts") -Recurse -Force
  }

  $beforeVideos = (Get-FileHash (Join-Path $root "videos.json") -Algorithm SHA256).Hash
  $beforeTopics = (Get-FileHash (Join-Path $root "topics.json") -Algorithm SHA256).Hash
  $first = (& node (Join-Path $projectDir "scripts\migrate-production-inventory.mjs") --data-dir $root --apply) | ConvertFrom-Json
  if (-not $first.ok -or $first.action -ne "applied") { throw "First migration did not apply." }
  $second = (& node (Join-Path $projectDir "scripts\migrate-production-inventory.mjs") --data-dir $root --apply) | ConvertFrom-Json
  if (-not $second.ok -or $second.action -ne "unchanged") { throw "Second migration was not idempotent." }
  & node (Join-Path $projectDir "scripts\migrate-production-inventory.mjs") --data-dir $root --rollback $first.backupDir | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Rollback command failed." }

  $afterVideos = (Get-FileHash (Join-Path $root "videos.json") -Algorithm SHA256).Hash
  $afterTopics = (Get-FileHash (Join-Path $root "topics.json") -Algorithm SHA256).Hash
  if ($beforeVideos -ne $afterVideos -or $beforeTopics -ne $afterTopics) {
    throw "Rollback did not restore the original videos/topics hashes."
  }

  [ordered]@{
    ok = $true
    sourceDataDir = $SourceDataDir
    sourceWasModified = $false
    firstApply = $first.action
    changedVideoCount = $first.changedVideoCount
    candidateCount = $first.candidateCount
    readyReserveCount = $first.readyReserveCount
    dailyFocusCount = $first.dailyFocusCount
    secondApply = $second.action
    rollbackHashesRestored = $true
  } | ConvertTo-Json -Compress
} finally {
  if ((Test-Path -LiteralPath $root) -and $root.StartsWith([System.IO.Path]::GetTempPath(), [System.StringComparison]::OrdinalIgnoreCase)) {
    Remove-Item -LiteralPath $root -Recurse -Force
  }
}
