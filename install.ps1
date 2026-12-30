# acaOS installer for Windows (foundations of 2026-09-27, D14, W5).
#
# Run it once, from the acaOS folder, in PowerShell:
#   powershell -ExecutionPolicy Bypass -File install.ps1
# Every step says what it will do and asks first. Nothing is scheduled and
# nothing is sent: routines are offered later, by hello-baby, only on a yes.
#
#   -Yes          accept every step (CI, or when you trust the defaults)
#   -NoOptional   skip the optional tools (VS Code, Obsidian)
#   -DryRun       print the commands, run none of them
#
# Required: Python 3.9+, Node 22+, the Python packages, the cockpit's
# packages, and Playwright's Chromium. Optional: VS Code, Obsidian.
# Installs go through winget, the package manager built into Windows 10/11.

param([switch]$Yes, [switch]$NoOptional, [switch]$DryRun)

$ErrorActionPreference = 'Continue'
$Root = $PSScriptRoot
$Failed = @()

function Say($text)  { Write-Host "`n==> $text" }
function Ok($text)   { Write-Host "    ok: $text" }
function Warn($text) { Write-Host "    !! $text" }
function Fail($text) { Warn $text; $script:Failed += $text }
function Ask($question) {
    if ($Yes) { return $true }
    $answer = Read-Host "    $question [y/N]"
    return $answer -match '^(y|yes|o|oui)$'
}
function Run([string]$exe, [string[]]$arguments) {
    Write-Host "    > $exe $($arguments -join ' ')"
    if ($DryRun) { return $true }
    # To the screen, not to the return value: a function returns everything
    # its commands print, and `if (Run ...)` would then always be true.
    & $exe @arguments | Out-Host
    return ($LASTEXITCODE -eq 0)
}
function Refresh-Path {
    # A winget install changes PATH for new windows only: reload it here.
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
                [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Winget-Install([string]$id) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Warn "winget is missing: install '$id' by hand (Microsoft Store, App Installer)"
        return $false
    }
    $done = Run 'winget' @('install', '-e', '--id', $id, '--accept-package-agreements', '--accept-source-agreements')
    Refresh-Path
    return $done
}
function Find-Python {
    # A base Python 3.9+, never another tool's virtual environment: a beta
    # tester's acaOS ran on the venv another AI agent had put first on the
    # PATH. `python` may also be the Microsoft Store stub, which opens the
    # Store instead of running: only an interpreter that answers counts.
    $code = "import sys, os`nif sys.version_info >= (3, 9):`n    print(sys.executable if sys.prefix == sys.base_prefix else os.path.join(sys.base_prefix, 'python.exe'))"
    foreach ($candidate in @(@('py', '-3'), @('python'))) {
        $exe = $candidate[0]
        if (-not (Get-Command $exe -ErrorAction SilentlyContinue)) { continue }
        $rest = @($candidate | Select-Object -Skip 1)
        $path = & $exe @rest -c $code 2>$null
        if ($LASTEXITCODE -eq 0 -and $path -and (Test-Path "$path".Trim())) { return "$path".Trim() }
    }
    return $null
}

Write-Host "acaOS installer (Windows). Folder: $Root"
if ($DryRun) { Write-Host "(dry run: nothing will be changed)" }

# 1. Python ---------------------------------------------------------------
Say '1/8 Python 3.9 or newer'
$Base = Find-Python
if (-not $Base -and (Ask 'Python 3.9+ is missing. Install it?')) {
    Winget-Install 'Python.Python.3.12' | Out-Null
    $Base = Find-Python
}
if ($Base) { Ok "$(& $Base --version) at $Base" } else { Fail 'Python 3.9+ not installed' }

# 2. acaOS's own environment ----------------------------------------------
# .venv at the root, recorded in .acaos\python-path: one path, in one file.
# Every script of acaOS switches to it by itself (lib/acaos/interpreter.py),
# the cockpit and the scheduled tasks use it, and the health check verifies
# it. No other tool's Python can stand in for it.
Say "2/8 acaOS's own Python environment (.venv)"
$Py = $null
if ($Base) {
    $Venv = Join-Path $Root '.venv'
    $VenvPython = Join-Path $Venv 'Scripts\python.exe'
    if (Test-Path $VenvPython) { $Py = $VenvPython; Ok "reusing $Venv" }
    elseif (Ask "Create acaOS's own environment in $Venv?") {
        if (Run $Base @('-m', 'venv', $Venv)) { $Py = $VenvPython }
        if ($DryRun) { $Py = $VenvPython }
    }
    if ($Py) {
        if (-not $DryRun) {
            New-Item -ItemType Directory -Force -Path (Join-Path $Root '.acaos') | Out-Null
            # No BOM: every reader takes the first line as a path.
            [IO.File]::WriteAllText((Join-Path $Root '.acaos\python-path'), "$Py`n")
        }
        Ok 'interpreter recorded in .acaos\python-path'
    } else { Fail "acaOS's environment not created" }
    $plain = Get-Command python -ErrorAction SilentlyContinue
    if ($plain -and $plain.Source -notlike '*WindowsApps*') { Ok 'a python command exists' }
    else { Warn "the python command is the Store stub or missing: in Settings, Apps, App execution aliases, turn off python.exe, then open a new terminal" }
}

# 3. Python packages ------------------------------------------------------
Say '3/8 Python packages (requirements.txt, into .venv)'
if ($Py -and (Ask "Install the packages into acaOS's environment?")) {
    if (Run $Py @('-m', 'pip', 'install', '-r', (Join-Path $Root 'requirements.txt'))) { Ok 'Python packages installed' }
    else { Fail 'Python packages not installed' }
}

# 4. Node -----------------------------------------------------------------
Say '4/8 Node 22 or newer (the cockpit)'
function Node-Ok {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
    return ([int](node -p "process.versions.node.split('.')[0]")) -ge 22
}
if (Node-Ok) { Ok "node $(node -v)" }
elseif (Ask 'Node 22+ is missing. Install it?') {
    Winget-Install 'OpenJS.NodeJS.LTS' | Out-Null
    if (Node-Ok) { Ok "node $(node -v)" } else { Fail 'Node 22+ not installed' }
}
else { Fail 'Node skipped' }

# 5. Cockpit packages -----------------------------------------------------
Say '5/8 Cockpit packages (desktop)'
if ((Node-Ok) -and (Ask "Install the cockpit's packages (npm ci)?")) {
    Push-Location (Join-Path $Root 'desktop')
    if (Run 'npm' @('ci', '--no-audit', '--no-fund')) { Ok 'cockpit packages installed' } else { Fail 'cockpit packages not installed' }
    Pop-Location
}

# 6. Playwright -----------------------------------------------------------
Say "6/8 Playwright's browser (scripts that read the web)"
if ($Py -and (Ask 'Download Chromium for Playwright?')) {
    # Never let Playwright delete the browsers other projects installed.
    $env:PLAYWRIGHT_SKIP_BROWSER_GC = '1'
    if (Run $Py @('-m', 'playwright', 'install', 'chromium')) { Ok 'Chromium ready' } else { Fail 'Playwright browser not installed' }
}

# 7. Optional tools -------------------------------------------------------
Say '7/8 Optional: VS Code, Obsidian, optional Python packages'
if ($NoOptional) { Ok 'skipped (-NoOptional)' }
else {
    if (Ask 'Install VS Code (an editor to open this folder)?') { Winget-Install 'Microsoft.VisualStudioCode' | Out-Null }
    if (Ask 'Install Obsidian (to read your knowledge vault)?') { Winget-Install 'Obsidian.Obsidian' | Out-Null }
    if ($Py -and (Ask 'Install the optional Python packages (CV as Word, Gmail and calendar, memory upgrade)?')) {
        if (Run $Py @('-m', 'pip', 'install', '-r', (Join-Path $Root 'requirements-optional.txt'))) { Ok 'optional packages installed' }
        else { Warn 'optional packages not installed' }
    }
}

# 8. Checks ---------------------------------------------------------------
Say '8/8 Checks'
if ($Py -and -not $DryRun) {
    Push-Location $Root
    & $Py scripts/healthcheck.py --format text | Select-Object -First 3
    & $Py scripts/agents.py detect | Select-String '"name"'
    Pop-Location
}

if ($Failed.Count -gt 0) {
    Write-Host "`nSome required steps did not complete:"
    $Failed | ForEach-Object { Write-Host "  - $_" }
    Write-Host 'Run install.ps1 again once they are fixed.'
    exit 1
}
Write-Host "`nDone. Open this folder in your coding agent and say: hello baby"
