param(
    [switch]$OpenBrowser,
    [switch]$CheckOnly,
    [string]$EdgePath
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$installDir = Join-Path $repoRoot 'target\codetrial-local'
$exePath = Join-Path $installDir 'codetrial-x86_64-pc-windows-msvc.exe'
$webDir = Join-Path $repoRoot 'web'
$appDir = Join-Path $env:LOCALAPPDATA 'CodeTrial\BrowserLocalAI'
$dataDir = Join-Path $appDir 'data'
$profileDir = Join-Path $appDir 'EdgeProfile'
if ($env:GOOGLE_API_KEY -or $env:GOOGLE_API_KEYS) {
    throw 'Local AI requires a shell without exported GOOGLE_API_KEY or GOOGLE_API_KEYS, so the first launch cannot import a cloud key.'
}

if (-not (Test-Path -LiteralPath $exePath)) {
    New-Item -ItemType Directory -Path $installDir -Force | Out-Null
    $release = Invoke-RestMethod 'https://api.github.com/repos/sysprog21/codetrial/releases/tags/latest'
    $asset = $release.assets | Where-Object { $_.name -eq 'codetrial-x86_64-pc-windows-msvc.zip' }
    if (-not $asset -or -not $asset.digest.StartsWith('sha256:')) { throw 'Release asset or SHA256 missing.' }
    $archive = Join-Path $installDir $asset.name
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $archive -UseBasicParsing
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $asset.digest.Substring(7)) {
        throw 'The downloaded archive did not match its SHA256.'
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $installDir -Force
}

# This launcher runs the browser interviewer only. A cloud key would also
# start a billed server interviewer when the existing token endpoint is used.
$configDir = $dataDir
foreach ($file in (Get-ChildItem -LiteralPath $configDir -Filter 'codetrial.env.*' -ErrorAction SilentlyContinue)) {
    if ($file.Name.EndsWith('.example')) { continue }
    if ((Get-Content -LiteralPath $file.FullName -Raw) -match '(?m)^\s*GOOGLE_API_KEYS?\s*=\s*[^\s#]+') {
        throw 'Local AI must use a config without GOOGLE_API_KEY or GOOGLE_API_KEYS. Remove that key in the local Setup page before starting this launcher.'
    }
}

# Restore checksum-pinned browser assets, including nested model manifests.
# The Windows launcher needs no POSIX shell for this installation step.
foreach ($manifest in (Get-ChildItem -LiteralPath (Join-Path $webDir 'vendor') -Filter FETCH -File -Recurse)) {
    $lines = @(Get-Content -LiteralPath $manifest.FullName | Where-Object { $_ -and -not $_.StartsWith('#') })
    if ($lines.Count -lt 2 -or $lines[0] -notmatch '^https://') { throw "Invalid vendor manifest: $($manifest.FullName)" }
    $sums = @{}
    foreach ($line in (Get-Content -LiteralPath (Join-Path $manifest.DirectoryName 'SHA256SUMS'))) {
        if ($line -match '^([0-9a-f]{64})  (.+)$') { $sums[$Matches[2]] = $Matches[1] }
    }
    foreach ($name in $lines[1..($lines.Count - 1)]) {
        if ($name -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$' -or -not $sums.ContainsKey($name)) { throw "Unpinned or invalid vendor filename: $name" }
        $destination = Join-Path $manifest.DirectoryName $name
        if ((Test-Path -LiteralPath $destination) -and (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant() -eq $sums[$name]) { continue }
        $temporary = Join-Path $manifest.DirectoryName ".local-$PID-$name.part"
        Write-Host "Downloading pinned browser asset: $name"
        try {
            Invoke-WebRequest -Uri ($lines[0] + $name) -OutFile $temporary -UseBasicParsing
            if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne $sums[$name]) { throw "SHA256 mismatch: $name" }
            Move-Item -LiteralPath $temporary -Destination $destination -Force
        } finally {
            if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
        }
    }
}
if ($CheckOnly) { Write-Host 'Local installation and pinned browser assets verified.'; exit 0 }

if ($OpenBrowser) {
    if (-not $EdgePath) {
        $EdgePath = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
    }
    if (-not (Test-Path -LiteralPath $EdgePath)) { throw 'Microsoft Edge was not found. Pass -EdgePath with its executable path.' }
    New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
    $running = Get-CimInstance Win32_Process -Filter "name='msedge.exe'" | Where-Object {
        $_.CommandLine -and $_.CommandLine.Contains($profileDir) -and $_.CommandLine -notmatch '--type='
    }
    if (-not $running) {
        $statePath = Join-Path $profileDir 'Local State'
        $browserState = if (Test-Path -LiteralPath $statePath) { Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json } else { [PSCustomObject]@{} }
        if (-not $browserState.PSObject.Properties['browser']) { $browserState | Add-Member browser ([PSCustomObject]@{}) }
        $flags = @($browserState.browser.enabled_labs_experiments | Where-Object { $_ -and $_ -notmatch '^edge-llm-prompt-api-for-default@' })
        $flags += 'edge-llm-prompt-api-for-default@1'
        $browserState.browser | Add-Member enabled_labs_experiments $flags -Force
        [IO.File]::WriteAllText($statePath, ($browserState | ConvertTo-Json -Depth 100), [Text.UTF8Encoding]::new($false))
    }
    # This is the interactive application window the user requested.
    Start-Process -FilePath $EdgePath -ArgumentList @("--user-data-dir=`"$profileDir`"", '--no-first-run', '--disable-sync', 'http://127.0.0.1:3000/?interviewer=local') | Out-Null
}

$listeners = @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -gt 0) {
    foreach ($listener in $listeners) {
        $existing = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
        if ($existing.ExecutablePath -ne $exePath -or -not $existing.CommandLine.Contains($webDir)) { throw 'Port 3000 is used by another server. Stop it before starting this local installation.' }
    }
    Write-Host 'CodeTrial is already running: http://127.0.0.1:3000/?interviewer=local'
    exit 0
}
Write-Host 'CodeTrial local AI: http://127.0.0.1:3000/?interviewer=local'
Write-Host 'First launch: save your LiveKit URL, API Key and API Secret. Leave the Google key empty.'
Write-Host 'Keep this terminal open. Press Ctrl+C to stop the server.'
& $exePath web --data-dir $dataDir --web-dir $webDir --web-addr 127.0.0.1:3000
exit $LASTEXITCODE
