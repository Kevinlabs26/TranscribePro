& {
    $gcloud = (Get-Command gcloud.cmd -CommandType Application -ErrorAction SilentlyContinue).Source
    if (-not $gcloud) {
        $gcloud = @(
            "$env:LOCALAPPDATA\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"
            "$env:ProgramFiles\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"
            "${env:ProgramFiles(x86)}\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"
        ) | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    }
    if (-not $gcloud) {
        throw 'gcloud.cmd not found. Install Google Cloud CLI and reopen Windows Terminal.'
    }

    $projectId = (Read-Host 'Google Cloud Project ID').Trim()
    if ($projectId -cnotmatch '^(?:[a-z0-9.-]+:)?[a-z][a-z0-9-]{4,28}[a-z0-9]$') {
        throw 'Enter the Project ID shown in Google Cloud Console.'
    }
    & $gcloud auth application-default login
    if ($LASTEXITCODE -ne 0) { throw 'Google sign-in failed. Review the error above.' }

    & $gcloud auth application-default set-quota-project $projectId
    if ($LASTEXITCODE -ne 0) { throw 'Could not set the quota project. Review the error above.' }
}
