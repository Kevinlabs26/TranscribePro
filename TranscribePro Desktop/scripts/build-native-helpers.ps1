param([switch]$Force)
$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$native = Join-Path $root "native"
$output = Join-Path $native "bin"
$cache = Join-Path $root ".runtime\native-sources"
$build = Join-Path $root ".runtime\native-build"
$lockPath = Join-Path $native "sources.lock.json"
$lock = Get-Content -Raw $lockPath | ConvertFrom-Json
$sampleRoot = Join-Path $cache ("samples-" + $lock.samples.commit)
$loopback = Join-Path $output "ApplicationLoopback.exe"
$sessions = Join-Path $output "AudioSessions.exe"
$provenancePath = Join-Path $output "build-provenance.json"
$fingerprint = (@($lockPath, $PSCommandPath, (Join-Path $native "AudioSessions.cpp")) | ForEach-Object {
    (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash
}) -join "-"

if (-not $Force -and (Test-Path $provenancePath) -and (Test-Path $loopback) -and (Test-Path $sessions)) {
    $previous = Get-Content -Raw $provenancePath | ConvertFrom-Json
    if ($previous.inputFingerprint -eq $fingerprint -and
        $previous.binaries.ApplicationLoopback -eq (Get-FileHash $loopback -Algorithm SHA256).Hash -and
        $previous.binaries.AudioSessions -eq (Get-FileHash $sessions -Algorithm SHA256).Hash) {
        Write-Host "Source-verified native helpers already prepared: $output"
        exit 0
    }
}

function Get-VerifiedSource($Url, $Destination, $Sha256) {
    if (-not (Test-Path -LiteralPath $Destination)) { Invoke-WebRequest -Uri $Url -OutFile $Destination }
    if ((Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash -ne $Sha256) {
        throw "Native source SHA256 mismatch: $Destination"
    }
}

New-Item -ItemType Directory -Force $cache, $sampleRoot, $build, $output | Out-Null
foreach ($file in $lock.samples.files) {
    Get-VerifiedSource $file.url (Join-Path $sampleRoot $file.name) $file.sha256
}
$wilZip = Join-Path $cache ("wil-" + $lock.wil.commit + ".zip")
Get-VerifiedSource $lock.wil.url $wilZip $lock.wil.sha256
# Always extract the verified archive; never reuse an arbitrary C:\tmp include tree.
Expand-Archive -LiteralPath $wilZip -DestinationPath $cache -Force
$wilBase = Join-Path $cache ("wil-" + $lock.wil.commit)
$wilRoot = Join-Path $wilBase "include"

$compiler = (Get-Command cl.exe -ErrorAction SilentlyContinue).Source
if (-not $compiler) {
    $vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path $vswhere) {
        $compiler = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -find 'VC/Tools/MSVC/**/bin/Hostx64/x64/cl.exe' | Select-Object -First 1
    }
}
if ($compiler) {
    $vcRoot = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $compiler) "..\..\.."))
    $compilerVersion = "MSVC " + [Diagnostics.FileVersionInfo]::GetVersionInfo($compiler).ProductVersion
} else {
    $compiler = (Get-Command clang-cl.exe -ErrorAction SilentlyContinue).Source
    $candidate = "C:\Program Files\LLVM\bin\clang-cl.exe"
    if (-not $compiler -and (Test-Path $candidate)) { $compiler = $candidate }
    if (-not $compiler) { throw "MSVC Build Tools or clang-cl.exe is required." }
    $compilerVersion = (& $compiler --version | Out-String).Trim()
}
$sdkRoot = "C:\Program Files (x86)\Windows Kits\10\Lib"
$sdk = Get-ChildItem $sdkRoot -Directory | Sort-Object Name -Descending | Where-Object {
    Test-Path (Join-Path $_.FullName "um\x64")
} | Select-Object -First 1
if (-not $sdk) { throw "Windows SDK libraries were not found." }
$includeArgs = @()
$linkArgs = @("/libpath:$($sdk.FullName)\um\x64", "/libpath:$($sdk.FullName)\ucrt\x64")
if ($vcRoot) {
    $includeArgs += @("/I", (Join-Path $vcRoot "include"))
    $linkArgs += "/libpath:$vcRoot\lib\x64"
}
foreach ($part in @("ucrt", "shared", "um", "winrt")) {
    $includeArgs += @("/I", "C:\Program Files (x86)\Windows Kits\10\Include\$($sdk.Name)\$part")
}

$mainText = Get-Content -Raw (Join-Path $sampleRoot "ApplicationLoopback.cpp")
$captureText = Get-Content -Raw (Join-Path $sampleRoot "LoopbackCapture.cpp")
if (-not $mainText.Contains("Sleep(10000);") -or -not $captureText.Contains("GENERIC_WRITE, 0, NULL")) {
    throw "Pinned upstream source no longer matches the reviewed loopback patches."
}
$patchedMain = Join-Path $build "ApplicationLoopback.cpp"
$patchedCapture = Join-Path $build "LoopbackCapture.cpp"
$mainText.Replace("Sleep(10000);", "Sleep(INFINITE);") | Set-Content -NoNewline $patchedMain -Encoding UTF8
$captureText.Replace("GENERIC_WRITE, 0, NULL", "GENERIC_WRITE, FILE_SHARE_READ, NULL") | Set-Content -NoNewline $patchedCapture -Encoding UTF8

Push-Location $build
try {
    # Keep diagnostic line numbers without embedding absolute source paths from WIL.
    & $compiler /nologo /utf-8 /std:c++20 /EHsc /DUNICODE /D_UNICODE /DRESULT_DIAGNOSTICS_LEVEL=2 @includeArgs /I $sampleRoot /I $wilRoot $patchedMain $patchedCapture /Fe:$loopback /link @linkArgs ole32.lib mmdevapi.lib mfplat.lib mf.lib mfuuid.lib shlwapi.lib
    if ($LASTEXITCODE -ne 0) { throw "ApplicationLoopback.exe build failed." }
    & $compiler /nologo /utf-8 /std:c++20 /EHsc /DUNICODE /D_UNICODE @includeArgs (Join-Path $native "AudioSessions.cpp") /Fe:$sessions /link @linkArgs ole32.lib uuid.lib
    if ($LASTEXITCODE -ne 0) { throw "AudioSessions.exe build failed." }
} finally {
    Pop-Location
}
Copy-Item -LiteralPath (Join-Path $sampleRoot "LICENSE") -Destination (Join-Path $output "SAMPLES-LICENSE.txt")
Copy-Item -LiteralPath (Join-Path $wilBase "LICENSE") -Destination (Join-Path $output "WIL-LICENSE.txt")
@{
    inputFingerprint = $fingerprint
    sources = $lock
    compiler = $compilerVersion
    windowsSdk = $sdk.Name
    binaries = @{
        ApplicationLoopback = (Get-FileHash $loopback -Algorithm SHA256).Hash
        AudioSessions = (Get-FileHash $sessions -Algorithm SHA256).Hash
    }
} | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $provenancePath -Encoding UTF8
Write-Host "Source-verified native helpers rebuilt: $output"
