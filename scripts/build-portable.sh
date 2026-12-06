#!/usr/bin/env bash
# Builds the Windows 64-bit portable zip from the CURRENT source and verifies the packaged app boots.
# Usage: bash scripts/build-portable.sh [outdir]      (needs node, npm, python3, curl, xvfb-run on Linux)
# Output: <outdir>/Xer-Browser-<version>-win-x64-portable.zip
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${1:-$ROOT/dist-portable}"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
VER="$(node -p "require('$ROOT/package.json').version")"
EVER="$(node -p "require('$ROOT/node_modules/electron/package.json').version")"
WORK="$OUT/work-$VER"
python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$WORK"; mkdir -p "$WORK"
CACHE="$OUT/electron-v$EVER-win32-x64.zip"
if [ ! -s "$CACHE" ]; then echo "downloading Windows Electron $EVER ..."; curl -fsSL -o "$CACHE" "https://github.com/electron/electron/releases/download/v$EVER/electron-v$EVER-win32-x64.zip"; fi
python3 - "$CACHE" "$WORK/Xer-Browser" <<'PY'
import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])
PY
# production-only dependencies (Electron itself comes from the Windows runtime above)
mkdir -p "$WORK/appsrc"; cp -r "$ROOT/src" "$ROOT/package.json" "$ROOT/package-lock.json" "$WORK/appsrc/"; if [ -d "$ROOT/build" ]; then cp -r "$ROOT/build" "$WORK/appsrc/"; fi
( cd "$WORK/appsrc" && npm ci --omit=dev --no-audit --no-fund >/dev/null )
python3 - "$WORK/appsrc/node_modules" <<'PY'
import sys, shutil, os
nm = sys.argv[1]
shutil.rmtree(os.path.join(nm, 'electron'), ignore_errors=True); shutil.rmtree(os.path.join(nm, '.bin'), ignore_errors=True)
PY
APP="$WORK/Xer-Browser/resources/app"; mkdir -p "$APP"
cp -r "$WORK/appsrc/src" "$WORK/appsrc/package.json" "$WORK/appsrc/node_modules" "$APP/"; if [ -d "$WORK/appsrc/build" ]; then cp -r "$WORK/appsrc/build" "$APP/"; fi
rm -f "$WORK/Xer-Browser/resources/default_app.asar"; mv "$WORK/Xer-Browser/electron.exe" "$WORK/Xer-Browser/Xer Browser.exe"
cat > "$WORK/Xer-Browser/README.txt" <<TXT
Xer Browser $VER (portable, Windows 64-bit)

1. Extract this whole folder anywhere (do not run it from inside the zip).
2. Double-click "Xer Browser.exe".
3. If Windows SmartScreen says "Windows protected your PC": click More info, then Run anyway.
   (The app is not code-signed yet.)

Claude assistant: press Ctrl+J and paste your Anthropic API key.
Game Mode: Ctrl+Shift+G.  Settings (gear icon): proxy / VPN, Model Hub (your own local AI), gaming, extensions.
Source and docs: https://github.com/zenxtyytv-cmyk/xer-browser
TXT
# sanity: the app inside the package must declare the same version and contain its entry point + deps
node -e "
const fs=require('fs'),A=process.argv[1]+'/';const p=require(A+'package.json');
if(p.version!==process.argv[2]) throw new Error('version mismatch '+p.version);
if(!fs.existsSync(A+p.main)) throw new Error('missing main');
for(const d of Object.keys(p.dependencies)) if(!fs.existsSync(A+'node_modules/'+d)) throw new Error('missing dep '+d);
console.log('package contents ok, version',p.version);" "$APP" "$VER"
# boot the exact packaged app files and check they really run
if command -v xvfb-run >/dev/null; then
  ( cd "$ROOT" && timeout 90 xvfb-run -a node test/pkgcheck.js "$APP" ) | tail -6
fi
ZIP="$OUT/Xer-Browser-$VER-win-x64-portable.zip"; rm -f "$ZIP"
python3 - "$WORK/Xer-Browser" "$ZIP" <<'PY'
import sys, os, zipfile
src, out = sys.argv[1], sys.argv[2]; base = os.path.dirname(src)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for root, _, files in os.walk(src):
        for f in files:
            p = os.path.join(root, f)
            if os.path.islink(p) and not os.path.exists(p): continue
            z.write(p, os.path.relpath(p, base))
assert zipfile.ZipFile(out).testzip() is None
print(out, round(os.path.getsize(out)/1e6, 1), 'MB')
PY
python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$WORK"
