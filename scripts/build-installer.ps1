<#
.SYNOPSIS
Builds the LarpCode Usage Windows x64 NSIS installer.

.DESCRIPTION
One-command rebuild: installs npm dependencies if they are missing, runs
`npm run build:installer` (electron-builder --win nsis --x64), then checks that
dist\LarpCode-Usage-Setup-<version>.exe exists and prints its path, size,
SHA256 and build duration. Fails loudly if the artifact is missing.

.PARAMETER ForceDependencyInstall
Run `npm install --no-audit --no-fund` even when dependencies are present.

.EXAMPLE
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-installer.ps1
#>
[CmdletBinding()]
param(
    [switch]$ForceDependencyInstall
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $repoRoot
try {
    $npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npmCommand) {
        $npmCommand = Get-Command npm -ErrorAction SilentlyContinue
    }
    if (-not $npmCommand) {
        throw 'npm was not found on PATH. Install Node.js 24 or newer and retry.'
    }
    $npm = $npmCommand.Source

    $builderPkg = Join-Path $repoRoot 'node_modules\electron-builder\package.json'
    $electronExe = Join-Path $repoRoot 'node_modules\electron\dist\electron.exe'
    if ($ForceDependencyInstall -or -not (Test-Path -LiteralPath $builderPkg) -or -not (Test-Path -LiteralPath $electronExe)) {
        Write-Host '[build-installer] Installing npm dependencies...'
        & $npm install --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) {
            throw "npm install failed with exit code $LASTEXITCODE."
        }
    } else {
        Write-Host '[build-installer] Dependencies already installed; skipping npm install.'
    }

    $pkgPath = Join-Path $repoRoot 'package.json'
    $pkg = Get-Content -Raw -LiteralPath $pkgPath | ConvertFrom-Json
    $version = [string]$pkg.version
    if ([string]::IsNullOrWhiteSpace($version)) {
        throw "Could not read a version from $pkgPath."
    }
    $artifact = Join-Path $repoRoot ("dist\LarpCode-Usage-Setup-{0}.exe" -f $version)

    # Builds are unsigned. Disable certificate auto-discovery so electron-builder
    # never picks up an unrelated certificate from the build machine.
    $env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'

    $started = Get-Date
    Write-Host "[build-installer] Building LarpCode Usage $version installer..."
    & $npm run build:installer
    $exitCode = $LASTEXITCODE
    $elapsed = (Get-Date) - $started
    if ($exitCode -ne 0) {
        throw "electron-builder failed with exit code $exitCode."
    }
    if (-not (Test-Path -LiteralPath $artifact -PathType Leaf)) {
        throw "Build finished but the expected installer artifact is missing: $artifact"
    }

    $file = Get-Item -LiteralPath $artifact
    $sha256 = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash.ToLowerInvariant()
    $sizeMb = [math]::Round($file.Length / 1MB, 2)
    $duration = '{0:n1}s' -f $elapsed.TotalSeconds

    Write-Host ''
    Write-Host '[build-installer] Build complete.'
    Write-Host ("  Artifact : {0}" -f $file.FullName)
    Write-Host ("  Size     : {0} bytes ({1} MB)" -f $file.Length, $sizeMb)
    Write-Host ("  SHA256   : {0}" -f $sha256)
    Write-Host ("  Duration : {0}" -f $duration)
} finally {
    Pop-Location
}
