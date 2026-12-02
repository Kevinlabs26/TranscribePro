# TranscribePro — developer preflight (not a full install test).
# Run from repo:  powershell -File scripts/smoke-preflight.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$env:PYTHONPATH = $Root

Write-Host "== TranscribePro preflight ==" -ForegroundColor Cyan
Write-Host "Root: $Root"

function Step($name, $block) {
  Write-Host "`n>> $name" -ForegroundColor Yellow
  & $block
  if ($LASTEXITCODE -ne 0 -and $null -ne $LASTEXITCODE) {
    throw "Step failed: $name (exit $LASTEXITCODE)"
  }
  Write-Host "OK $name" -ForegroundColor Green
}

Step "npm typecheck" {
  npm run typecheck
}

$py = Join-Path $Root ".runtime\python314\python.exe"
if (-not (Test-Path $py)) {
  Write-Host "Embedded Python missing; running prepare:python..." -ForegroundColor DarkYellow
  npm run prepare:python
}

Step "pytest (export + offline + runtime sample)" {
  & $py -I -m pytest `
    tests/test_docx_export.py `
    tests/test_offline_mode.py `
    tests/test_runtime_guards.py::test_export_endpoint_honors_session_and_rejects_unknown_format `
    -q --basetemp .pytest-tmp-smoke
}

Step "python-docx import" {
  & $py -I -c "import sys; sys.path.insert(0, r'''$Root'''); import docx; print('python-docx', docx.__version__)"
}

Step "config update URL default" {
  & $py -I -c "import sys; sys.path.insert(0, r'''$Root'''); from config import UPDATE_CHECK_URL, GITHUB_REPO, APP_VERSION; print('version', APP_VERSION); print('repo', GITHUB_REPO); print('update', UPDATE_CHECK_URL or '(empty)')"
}

Write-Host "`n== Preflight passed ==" -ForegroundColor Green
Write-Host "Next: npm run dist:byo  then follow docs/RELEASE_SMOKE.md on a clean machine."
