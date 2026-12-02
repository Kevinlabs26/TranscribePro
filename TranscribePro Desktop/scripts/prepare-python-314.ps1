param([switch]$Force)
$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$runtimeRoot = Join-Path $root ".runtime"
$version = "3.14.10"
# Published at https://www.python.org/downloads/release/python-31410/
$runtimeSha256 = "90905e64a840557d8c1bc4f5b74db3d7ee85e3ffb217611cac1c7813acea4159"
$target = Join-Path $runtimeRoot "python314"
$previous = Join-Path $runtimeRoot "python314-previous"
$requirements = Join-Path $root "requirements.txt"
$lock = Join-Path $root "requirements-windows-py314.lock"
$bootstrap = Join-Path $root "requirements-bootstrap.lock"
$requirementsHash = (Get-FileHash -LiteralPath $requirements -Algorithm SHA256).Hash.ToLowerInvariant()
if (-not ((Get-Content -Raw $lock).Contains("requirements.txt SHA256: $requirementsHash"))) {
    throw "requirements.txt changed: review the environment and regenerate the Python lock."
}
$stamp = "$version-" + ((@($lock, $bootstrap, $PSCommandPath) | ForEach-Object {
    (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash
}) -join "-")

function Assert-RuntimePath($Path) {
    $full = [IO.Path]::GetFullPath($Path)
    if (-not $full.StartsWith($runtimeRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing runtime operation outside $runtimeRoot"
    }
    if ((Test-Path -LiteralPath $runtimeRoot) -and ((Get-Item -LiteralPath $runtimeRoot).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "The runtime root must not be a link."
    }
    if ((Test-Path -LiteralPath $Path) -and ((Get-Item -LiteralPath $Path).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "The runtime directory must not be a link."
    }
}

function Run-Python($Python, $Arguments) {
    & $Python -I @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Python preparation failed (exit $LASTEXITCODE)." }
}

function Test-Runtime($Python) {
    $importErrors = & $Python -I -c "import fastapi, uvicorn, edge_tts, numpy, soundcard, sounddevice, soundfile, docx, pytest, pytest_asyncio, sherpa_onnx, faster_whisper, ctranslate2, av, onnxruntime; from google.cloud import texttospeech; from zoneinfo import ZoneInfo; ZoneInfo('America/Los_Angeles')" 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Runtime import validation failed: $importErrors"
        return $false
    }
    # Reject undeclared distributions as well as missing/wrong versions.
    $versionErrors = & $Python -I -c "import importlib.metadata as m, pathlib, re, sys; norm=lambda s: re.sub(r'[-_.]+', '-', s).lower(); expected=dict(line.split(' --hash=')[0].split('==') for line in pathlib.Path(sys.argv[1]).read_text().splitlines() if line and not line.startswith('#')); actual={norm(d.metadata['Name']): d.version for d in m.distributions()}; diff={name: (expected.get(name), actual.get(name)) for name in expected.keys() | actual.keys() if expected.get(name) != actual.get(name)}; print(diff) if diff else None; sys.exit(bool(diff))" $lock 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Runtime package validation failed: $versionErrors"
        return $false
    }
    return $true
}

$ready = Join-Path $target ".ready"
$python = Join-Path $target "python.exe"
if (-not $Force -and (Test-Path -LiteralPath $python) -and (Test-Path -LiteralPath $ready)) {
    if (((Get-Content -Raw $ready).Trim() -eq $stamp) -and (Test-Runtime $python)) {
        Write-Host "Hash-locked Python $version runtime already prepared: $target"
        exit 0
    }
}

$tmp = Join-Path $runtimeRoot "_tmp"
New-Item -ItemType Directory -Force $tmp | Out-Null
$zip = Join-Path $tmp "python-$version-embed-amd64.zip"
if (-not (Test-Path -LiteralPath $zip)) {
    Write-Host "Downloading pinned Python $version embeddable runtime..."
    Invoke-WebRequest -Uri "https://www.python.org/ftp/python/$version/python-$version-embed-amd64.zip" -OutFile $zip
}
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $runtimeSha256) {
    throw "Python embeddable archive SHA256 does not match Python.org."
}
# Execute only the hash-verified pip wheel; never fetch/execute a mutable get-pip.py.
$pipLine = Get-Content $bootstrap | Where-Object { $_ -match '^pip @ ' } | Select-Object -First 1
if ($pipLine -notmatch '^pip @ (https://files\.pythonhosted\.org/\S+\.whl) --hash=sha256:([a-f0-9]{64})$') {
    throw "Invalid pip bootstrap lock."
}
$pipUrl = $Matches[1]
$pipHash = $Matches[2]
$pipWheel = Join-Path $tmp ([IO.Path]::GetFileName(([Uri]$pipUrl).AbsolutePath))
if (-not (Test-Path -LiteralPath $pipWheel)) { Invoke-WebRequest -Uri $pipUrl -OutFile $pipWheel }
if ((Get-FileHash -LiteralPath $pipWheel -Algorithm SHA256).Hash -ne $pipHash) {
    throw "pip bootstrap wheel SHA256 mismatch."
}
# Install at the final path: Windows console launchers embed the interpreter
# path and cannot safely be moved from a staging directory. Restore on failure.
Assert-RuntimePath $target
Assert-RuntimePath $previous
if (Test-Path -LiteralPath $previous) { Remove-Item -LiteralPath $previous -Recurse -Force }
if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination $previous }
try {
    New-Item -ItemType Directory -Force $target | Out-Null
    Expand-Archive -LiteralPath $zip -DestinationPath $target -Force
    $pth = Join-Path $target "python314._pth"
    (Get-Content $pth) -replace "#import site", "import site" | Set-Content $pth -Encoding ASCII
    Run-Python $python @("-c", "import sys, runpy; sys.path.insert(0, sys.argv.pop(1)); runpy.run_module('pip', run_name='__main__')", $pipWheel,
        "--isolated", "--disable-pip-version-check", "install", "--require-hashes", "--only-binary=:all:",
        "--index-url=https://pypi.org/simple", "-r", $bootstrap)
    Run-Python $python @("-m", "pip", "--isolated", "--disable-pip-version-check", "install", "--require-hashes",
        "--only-binary=:all:", "--no-binary=zhconv", "--no-build-isolation", "--index-url=https://pypi.org/simple", "-r", $lock)
    # setuptools is a pinned build-only backend for zhconv, not an application dependency.
    Run-Python $python @("-m", "pip", "uninstall", "--yes", "setuptools")
    Run-Python $python @("-m", "pip", "check")
    if (-not (Test-Runtime $python)) { throw "Prepared runtime failed import/version validation." }
    Set-Content -LiteralPath $ready -Value $stamp -Encoding ASCII
} catch {
    Assert-RuntimePath $target
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    if (Test-Path -LiteralPath $previous) { Move-Item -LiteralPath $previous -Destination $target }
    throw
}
Write-Host "Hash-locked Python $version runtime ready: $target"
