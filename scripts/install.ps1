<#
.SYNOPSIS
    Creates (or removes) the "LarpCode Usage" Desktop shortcut.

.DESCRIPTION
    The shortcut runs scripts\launch.vbs through wscript.exe. That launcher starts
    the Electron shell when its binary is installed and otherwise falls back to
    Microsoft Edge in app mode with a hidden local API server on 127.0.0.1:4319.

.PARAMETER Remove
    Deletes the Desktop shortcut instead of creating it.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1 -Remove
#>
[CmdletBinding()]
param(
    [switch]$Remove
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$desktopDir = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopDir 'LarpCode Usage.lnk'

if ($Remove) {
    if (Test-Path -LiteralPath $shortcutPath) {
        Remove-Item -LiteralPath $shortcutPath -Force
        Write-Output "Removed shortcut: $shortcutPath"
    } else {
        Write-Output "Shortcut not found: $shortcutPath"
    }
    return
}

$launcher = Join-Path $root 'scripts\launch.vbs'
if (-not (Test-Path -LiteralPath $launcher)) {
    throw "Launcher script not found: $launcher"
}

$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'

function Get-IconLocation {
    param(
        [string]$Path,
        [int]$Index
    )
    # Quote paths that contain spaces so WScript.Shell stores "<path>",<index>.
    if ($Path -match '\s') { return '"' + $Path + '",' + $Index }
    return $Path + ',' + $Index
}

$iconFile = Join-Path $root 'public\assets\icon.ico'
if (Test-Path -LiteralPath $iconFile) {
    $iconLocation = Get-IconLocation -Path $iconFile -Index 0
} else {
    $shell32 = Join-Path $env:WINDIR 'System32\shell32.dll'
    $iconLocation = Get-IconLocation -Path $shell32 -Index 13
}

# Built from a code point so this file stays pure ASCII for Windows PowerShell 5.1.
$description = 'LarpCode Usage ' + [char]0x2014 + ' local token usage dashboard'

if (-not (Test-Path -LiteralPath $desktopDir)) {
    New-Item -ItemType Directory -Path $desktopDir -Force | Out-Null
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $wscript
$shortcut.Arguments = '"' + $launcher + '"'
$shortcut.WorkingDirectory = $root
$shortcut.Description = $description
$shortcut.IconLocation = $iconLocation
$shortcut.WindowStyle = 1
$shortcut.Save()

Write-Output "Created shortcut: $shortcutPath"
Write-Output ("  Target:           " + $shortcut.TargetPath)
Write-Output ("  Arguments:        " + $shortcut.Arguments)
Write-Output ("  WorkingDirectory: " + $shortcut.WorkingDirectory)
Write-Output ("  IconLocation:     " + $shortcut.IconLocation)
Write-Output ("  Description:      " + $shortcut.Description)
