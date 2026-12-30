#!/usr/bin/env bash
# acaOS installer for macOS and Linux (foundations of 2026-09-27, D14, W5).
#
# Run it once, from the acaOS folder:   bash install.sh
# Every step says what it will do and asks first. Nothing is scheduled and
# nothing is sent: routines are offered later, by hello-baby, only on a yes.
#
#   --yes           accept every step (CI, or when you trust the defaults)
#   --no-optional   skip the optional tools (VS Code, Obsidian)
#   --dry-run       print the commands, run none of them
#
# Required: Python 3.9+, Node 22+, the Python packages, the cockpit's
# packages, and Playwright's Chromium. Optional: VS Code, Obsidian.

set -u
YES=0; OPTIONAL=1; DRY=0
for arg in "$@"; do
  case "$arg" in
    --yes|-y) YES=1 ;;
    --no-optional) OPTIONAL=0 ;;
    --dry-run) DRY=1 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "unknown option: $arg"; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")" && pwd)"
OS="$(uname -s)"
FAILED=""

say()  { printf '\n==> %s\n' "$*"; }
ok()   { printf '    ok: %s\n' "$*"; }
warn() { printf '    !! %s\n' "$*"; }
ask()  {
  [ "$YES" = 1 ] && return 0
  printf '    %s [y/N] ' "$1"
  read -r answer || return 1
  case "$answer" in y|Y|yes|o|O|oui) return 0 ;; esac
  return 1
}
run()  { printf '    $ %s\n' "$*"; [ "$DRY" = 1 ] || "$@"; }
fail() { warn "$1"; FAILED="$FAILED\n  - $1"; }

pkg_install() {
  # Install packages with the machine's own package manager.
  if [ "$OS" = "Darwin" ]; then
    if ! command -v brew >/dev/null 2>&1; then
      warn "Homebrew is needed to install $*: see https://brew.sh, then run this again"
      return 1
    fi
    run brew install "$@"
  elif command -v apt-get >/dev/null 2>&1; then run sudo apt-get install -y "$@"
  elif command -v dnf >/dev/null 2>&1; then run sudo dnf install -y "$@"
  elif command -v pacman >/dev/null 2>&1; then run sudo pacman -S --noconfirm "$@"
  elif command -v zypper >/dev/null 2>&1; then run sudo zypper install -y "$@"
  else warn "no known package manager: install $* by hand"; return 1
  fi
}

version_ok() {  # version_ok <command> <major> <minor>
  "$1" -c "import sys; sys.exit(0 if sys.version_info >= ($2, $3) else 1)" >/dev/null 2>&1
}

echo "acaOS installer ($OS). Folder: $ROOT"
[ "$DRY" = 1 ] && echo "(dry run: nothing will be changed)"

# 1. Python ---------------------------------------------------------------
say "1/8 Python 3.9 or newer"
# A base Python, never another tool's virtual environment: a beta tester's
# acaOS ran on the venv another AI agent had put first on the PATH, and
# worked only thanks to packages that agent had installed.
base_python() {
  for c in python3 python python3.13 python3.12 python3.11 python3.10 python3.9 \
           /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
    command -v "$c" >/dev/null 2>&1 || continue
    version_ok "$c" 3 9 || continue
    # Inside a venv, point at the Python it was built from.
    "$c" -c "import sys, os
if sys.prefix == sys.base_prefix: print(sys.executable)
else:
    for name in ('python3', 'python'):
        p = os.path.join(sys.base_prefix, 'bin', name)
        if os.path.exists(p): print(p); break" 2>/dev/null && return 0
  done
  return 1
}
BASE="$(base_python | head -1)"
if [ -z "$BASE" ]; then
  if ask "Python 3.9+ is missing. Install it?"; then
    if [ "$OS" = "Darwin" ]; then pkg_install python@3.12; else pkg_install python3 python3-venv python3-pip; fi
    BASE="$(base_python | head -1)"
  fi
fi
if [ -n "$BASE" ]; then ok "$("$BASE" --version 2>&1) at $BASE"; else fail "Python 3.9+ not installed"; fi

# 2. acaOS's own environment ----------------------------------------------
# .venv/ at the root, recorded in .acaos/python-path: one path, in one file.
# Every script of acaOS switches to it by itself (lib/acaos/interpreter.py),
# the cockpit and the scheduled tasks use it, and the health check verifies
# it. No other tool's Python can stand in for it, and nothing is installed
# into the system's Python (no PEP 668 conflict either).
say "2/8 acaOS's own Python environment (.venv)"
PY=""
if [ -n "$BASE" ]; then
  VENV="$ROOT/.venv"
  if [ -x "$VENV/bin/python" ] && version_ok "$VENV/bin/python" 3 9; then
    PY="$VENV/bin/python"; ok "reusing $VENV"
  elif ask "Create acaOS's own environment in $VENV?"; then
    if ! run "$BASE" -m venv "$VENV"; then
      # Debian and Ubuntu ship venv separately.
      ask "The venv module is missing. Install it?" && pkg_install python3-venv && run "$BASE" -m venv "$VENV"
    fi
    [ -x "$VENV/bin/python" ] && PY="$VENV/bin/python"
    [ "$DRY" = 1 ] && PY="$VENV/bin/python"
  fi
  if [ -n "$PY" ]; then
    if [ "$DRY" = 0 ]; then mkdir -p "$ROOT/.acaos" && printf '%s\n' "$PY" > "$ROOT/.acaos/python-path"; fi
    ok "interpreter recorded in .acaos/python-path"
  else fail "acaOS's environment not created"
  fi
  # The hooks of Claude Code call `python`: it must at least exist. acaOS
  # then switches to .venv by itself.
  if command -v python >/dev/null 2>&1; then ok "a python command exists"
  elif ask "Create a python command (a link to $BASE in ~/.local/bin)?"; then
    run mkdir -p "$HOME/.local/bin"
    run ln -sf "$BASE" "$HOME/.local/bin/python"
    case ":$PATH:" in
      *":$HOME/.local/bin:"*) ok "~/.local/bin is already on your PATH" ;;
      *) profile="$HOME/.profile"; [ "$OS" = "Darwin" ] && profile="$HOME/.zprofile"
         if [ "$DRY" = 0 ]; then printf '\n# added by the acaOS installer\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$profile"; fi
         ok "~/.local/bin added to your PATH in $profile (open a new terminal)" ;;
    esac
  else warn "without a python command, the hooks of Claude Code will not run"
  fi
fi

# 3. Python packages ------------------------------------------------------
say "3/8 Python packages (requirements.txt, into .venv)"
if [ -n "$PY" ]; then
  if ask "Install the packages into acaOS's environment?"; then
    run "$PY" -m pip install -r "$ROOT/requirements.txt" && ok "Python packages installed" || fail "Python packages not installed"
  else fail "Python packages skipped"
  fi
fi

# 4. Node -----------------------------------------------------------------
say "4/8 Node 22 or newer (the cockpit)"
node_ok() { command -v node >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 22 ]; }
if node_ok; then ok "node $(node -v)"
elif ask "Node 22+ is missing. Install it?"; then
  if [ "$OS" = "Darwin" ]; then pkg_install node; else pkg_install nodejs npm; fi
  node_ok && ok "node $(node -v)" || fail "Node 22+ not available (your distribution may ship an older one: https://nodejs.org)"
else fail "Node skipped"
fi

# 5. Cockpit packages -----------------------------------------------------
say "5/8 Cockpit packages (desktop/)"
if node_ok && ask "Install the cockpit's packages (npm ci)?"; then
  (cd "$ROOT/desktop" && run npm ci --no-audit --no-fund) && ok "cockpit packages installed" || fail "cockpit packages not installed"
fi

# 6. Playwright -----------------------------------------------------------
say "6/8 Playwright's browser (scripts that read the web)"
if [ -n "$PY" ] && ask "Download Chromium for Playwright?"; then
  # Never let Playwright delete the browsers other projects installed.
  export PLAYWRIGHT_SKIP_BROWSER_GC=1
  run "$PY" -m playwright install chromium && ok "Chromium ready" || fail "Playwright browser not installed"
fi

# 7. Optional tools -------------------------------------------------------
say "7/8 Optional: VS Code, Obsidian, optional Python packages"
if [ "$OPTIONAL" = 0 ]; then ok "skipped (--no-optional)"
else
  if [ "$OS" = "Darwin" ] && command -v brew >/dev/null 2>&1; then
    ask "Install VS Code (an editor to open this folder)?" && run brew install --cask visual-studio-code
    ask "Install Obsidian (to read your knowledge vault)?" && run brew install --cask obsidian
  else
    echo "    VS Code: https://code.visualstudio.com   Obsidian: https://obsidian.md"
  fi
  if [ -n "$PY" ] && ask "Install the optional Python packages (CV as Word, Gmail and calendar, memory upgrade)?"; then
    run "$PY" -m pip install -r "$ROOT/requirements-optional.txt" && ok "optional packages installed" || warn "optional packages not installed"
  fi
fi

# 8. Checks ---------------------------------------------------------------
say "8/8 Checks"
if [ -n "$PY" ] && [ "$DRY" = 0 ]; then
  (cd "$ROOT" && "$PY" scripts/healthcheck.py --format text | head -3)
  (cd "$ROOT" && "$PY" scripts/agents.py detect | grep '"name"' || echo "    no known coding agent found yet: docs/COMPATIBILITY.md")
fi

if [ -n "$FAILED" ]; then
  printf '\nSome required steps did not complete:%b\nRun bash install.sh again once they are fixed.\n' "$FAILED"
  exit 1
fi
printf '\nDone. Open this folder in your coding agent and say: hello baby\n'
