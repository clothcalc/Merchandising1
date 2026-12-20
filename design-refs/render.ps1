#requires -Version 5.1
<#
.SYNOPSIS
Exports GMMS Phase 0 design concepts to PNG and, by default, captures DOM metrics.

.DESCRIPTION
Run this on a workstation with Chrome or Edge. The script is intentionally relative to its
own folder, so the repository can be renamed or moved. It does not require a web server.
Every screen is rendered at 1600 x 1000 CSS pixels with a 1.5 device scale factor, producing
2400 x 1500 PNGs. Section files are rendered one at a time; they are never combined.

.PARAMETER Browser
Optional full path to chrome.exe, msedge.exe, or chromium.exe. If omitted, CHROME_PATH and
the usual Windows install locations are checked.

.PARAMETER SkipExisting
Keep already rendered PNGs and only export screens whose PNG is missing. Metrics are still
collected for kept screens unless -NoMetrics is also supplied.

.PARAMETER NoMetrics
Skip the --dump-dom pass that writes debug overlay HTML for each screen.

.PARAMETER Only
Optional screen filter, for example -Only 01 or -Only 01-command-center.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\render.ps1 -SkipExisting

.EXAMPLE
pwsh -File .\render.ps1 -Only 01
#>
param(
    [string]$Browser,
    [switch]$SkipExisting,
    [switch]$NoMetrics,
    [string]$Only
)

$ErrorActionPreference = 'Stop'

function Find-GmmsBrowser {
    param([string]$Requested)

    $candidates = New-Object System.Collections.Generic.List[string]
    if ($Requested) { $candidates.Add($Requested) }
    if ($env:CHROME_PATH) { $candidates.Add($env:CHROME_PATH) }

    $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
    $programFiles = @($env:ProgramFiles, $env:ProgramFilesW6432, $programFilesX86)
    foreach ($root in ($programFiles | Where-Object { $_ })) {
        $candidates.Add((Join-Path $root 'Google\Chrome\Application\chrome.exe'))
        $candidates.Add((Join-Path $root 'Microsoft\Edge\Application\msedge.exe'))
    }
    if ($env:LOCALAPPDATA) {
        $candidates.Add((Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'))
        $candidates.Add((Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe'))
    }

    foreach ($command in (Get-Command chrome.exe, msedge.exe, chromium.exe -ErrorAction SilentlyContinue)) {
        if ($command.Source) { $candidates.Add($command.Source) }
    }

    foreach ($candidate in $candidates) {
        if (-not $candidate) { continue }
        $trimmed = $candidate.Trim().Trim('"')
        if (Test-Path -LiteralPath $trimmed -PathType Leaf) {
            return (Resolve-Path -LiteralPath $trimmed).Path
        }
    }

    throw "No Chrome or Edge executable was found. Pass -Browser with a full path, or set CHROME_PATH."
}

function ConvertTo-CommandLineArgument {
    param([string]$Value)

    # None of the browser arguments contain embedded double quotes. Quote any
    # argument that carries a space, such as a Windows path with a space in it.
    if ($Value -match '\s') { return '"' + $Value + '"' }
    return $Value
}

$browserPath = Find-GmmsBrowser -Requested $Browser
$htmlDir = Join-Path $PSScriptRoot 'html'
$pngDir = Join-Path $PSScriptRoot 'png'
$debugDir = Join-Path $pngDir '_debug'
$profileDir = Join-Path ([System.IO.Path]::GetTempPath()) ('gmms-render-' + [guid]::NewGuid().ToString('N'))

$screens = @(Get-ChildItem -LiteralPath $htmlDir -Filter '??-*.html' -File | Sort-Object Name)
if ($Only) {
    $screens = @($screens | Where-Object { $_.BaseName -like "*$Only*" -or $_.Name -like "*$Only*" })
    if ($screens.Count -eq 0) {
        throw "No screen matches -Only '$Only' in $htmlDir"
    }
}
if ($screens.Count -eq 0) {
    throw "No screen files matched ??-*.html in $htmlDir"
}

New-Item -ItemType Directory -Path $pngDir -Force | Out-Null
if (-not $NoMetrics) {
    New-Item -ItemType Directory -Path $debugDir -Force | Out-Null
}
New-Item -ItemType Directory -Path $profileDir -Force | Out-Null

Write-Host ("Browser : {0}" -f $browserPath)
Write-Host ("HTML    : {0} ({1} sections)" -f $htmlDir, $screens.Count)
Write-Host ("Output  : {0}" -f $pngDir)
Write-Host ''

$commonArgs = @(
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--no-first-run',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-default-apps',
    '--metrics-recording-only',
    '--mute-audio',
    '--hide-scrollbars',
    "--user-data-dir=$profileDir"
)

$rendered = 0
$skipped = 0
$metricCount = 0
$failures = New-Object System.Collections.Generic.List[string]
$exitCode = 0

try {
    foreach ($screen in $screens) {
        $pngPath = Join-Path $pngDir ($screen.BaseName + '.png')
        $url = ([System.Uri]::new($screen.FullName)).AbsoluteUri
        $label = $screen.BaseName

        if ($SkipExisting -and (Test-Path -LiteralPath $pngPath) -and ((Get-Item -LiteralPath $pngPath).Length -gt 10000)) {
            Write-Host ("[skip] {0} (PNG already exists)" -f $label)
            $skipped++
        }
        else {
            $shotPath = Join-Path $pngDir ($screen.BaseName + '.render-' + [guid]::NewGuid().ToString('N') + '.png')
            try {
                $shotArgs = $commonArgs + @(
                    '--run-all-compositor-stages-before-draw',
                    '--force-device-scale-factor=1.5',
                    '--window-size=1600,1000',
                    '--virtual-time-budget=3000',
                    "--screenshot=$shotPath",
                    $url
                )

                # Headless Chrome writes the screenshot even when it reports a
                # non-zero process code in some builds. Treat a fresh, usable PNG
                # as the source of truth and keep native stderr from stopping us.
                $previousErrorAction = $ErrorActionPreference
                $ErrorActionPreference = 'Continue'
                try {
                    & $browserPath @shotArgs 2>$null | Out-Null
                    $shotExit = $LASTEXITCODE
                }
                finally {
                    $ErrorActionPreference = $previousErrorAction
                }

                if (-not (Test-Path -LiteralPath $shotPath)) {
                    throw "Chrome exited with code $shotExit without writing the PNG."
                }
                $shotFile = Get-Item -LiteralPath $shotPath
                if ($shotFile.Length -lt 10000) {
                    throw "The PNG is suspiciously small ($($shotFile.Length) bytes); the capture probably failed."
                }

                Move-Item -LiteralPath $shotPath -Destination $pngPath -Force
                Write-Host ("[png]  {0}" -f $label)
                $rendered++
            }
            catch {
                Write-Warning ("Render failed for {0}: {1}" -f $screen.BaseName, $_.Exception.Message)
                $failures.Add($screen.BaseName)
                if (Test-Path -LiteralPath $shotPath) {
                    Remove-Item -LiteralPath $shotPath -Force -ErrorAction SilentlyContinue
                }
            }
        }

        if (-not $NoMetrics) {
            $domOut = Join-Path $debugDir ($screen.BaseName + '.dom.tmp.' + [guid]::NewGuid().ToString('N') + '.html')
            $domErr = Join-Path $debugDir ($screen.BaseName + '.dom.tmp.' + [guid]::NewGuid().ToString('N') + '.err.txt')
            $debugPath = Join-Path $debugDir ($screen.BaseName + '.dom.html')
            try {
                $domArgs = $commonArgs + @(
                    '--dump-dom',
                    '--force-device-scale-factor=1',
                    '--window-size=1600,1000',
                    '--virtual-time-budget=3500',
                    ($url + '?debug=1')
                )
                $argumentLine = (($domArgs | ForEach-Object { ConvertTo-CommandLineArgument $_ }) -join ' ')
                $domProcess = Start-Process -FilePath $browserPath -ArgumentList $argumentLine -Wait -PassThru -WindowStyle Hidden -RedirectStandardOutput $domOut -RedirectStandardError $domErr

                $domText = ''
                if (Test-Path -LiteralPath $domOut) {
                    $domText = [System.IO.File]::ReadAllText($domOut, [System.Text.Encoding]::UTF8)
                }
                if ([string]::IsNullOrWhiteSpace($domText)) {
                    throw "No DOM was returned (Chrome exit code $($domProcess.ExitCode))."
                }
                if ($domText -notmatch '__gmms_metrics') {
                    throw "The DOM arrived but the debug metrics overlay was not found."
                }

                Move-Item -LiteralPath $domOut -Destination $debugPath -Force
                Write-Host ("[dom]  {0}" -f $label)
                $metricCount++
            }
            catch {
                Write-Warning ("Metrics failed for {0}: {1}" -f $screen.BaseName, $_.Exception.Message)
                $failures.Add($screen.BaseName)
            }
            finally {
                if (Test-Path -LiteralPath $domOut) { Remove-Item -LiteralPath $domOut -Force -ErrorAction SilentlyContinue }
                if (Test-Path -LiteralPath $domErr) { Remove-Item -LiteralPath $domErr -Force -ErrorAction SilentlyContinue }
            }
        }
    }
}
finally {
    if (Test-Path -LiteralPath $profileDir) {
        Remove-Item -LiteralPath $profileDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ''
Write-Host ("Rendered: {0}   Skipped: {1}   Metrics: {2}" -f $rendered, $skipped, $metricCount)
if (-not $NoMetrics) {
    Write-Host ("Debug DOMs: {0}" -f $debugDir)
}
if ($failures.Count -gt 0) {
    $uniqueFailures = $failures | Select-Object -Unique
    Write-Warning ("Sections needing attention: {0}" -f ($uniqueFailures -join ', '))
    $exitCode = 1
}

if ($exitCode -ne 0) { exit $exitCode }
