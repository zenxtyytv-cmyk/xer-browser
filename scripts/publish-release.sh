#!/usr/bin/env bash
# Builds the Windows portable for the CURRENT package.json version and publishes it as a GitHub release.
# Safe to run every day: if the release for this version already exists with its zip, it does nothing.
# Needs: GITHUB_ACCESS_TOKEN in the environment, plus what scripts/build-portable.sh needs.
# Usage: bash scripts/publish-release.sh [outdir]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${1:-$ROOT/dist-portable}"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
: "${GITHUB_ACCESS_TOKEN:?GITHUB_ACCESS_TOKEN is not set}"
REPO="${XER_REPO:-zenxtyytv-cmyk/xer-browser}"; API="https://api.github.com/repos/$REPO"; AUTH="Authorization: Bearer $GITHUB_ACCESS_TOKEN"
VER="$(node -p "require('$ROOT/package.json').version")"; TAG="v$VER"; ZIPNAME="Xer-Browser-$VER-win-x64-portable.zip"

# 1) already published? then stop (idempotent: a re-run never creates duplicates)
REL="$(curl -s -H "$AUTH" "$API/releases/tags/$TAG" || true)"
if echo "$REL" | python3 -c "import sys,json;d=json.load(sys.stdin);sys.exit(0 if d.get('id') and any(a['name']=='$ZIPNAME' and a['state']=='uploaded' for a in d.get('assets',[])) else 1)" 2>/dev/null; then
  echo "release $TAG already published with $ZIPNAME, nothing to do"; exit 0
fi

# 2) the tag must point at a commit that is on main and contains this version
HEAD_SHA="$(git -C "$ROOT" rev-parse HEAD)"
git -C "$ROOT" fetch -q origin main 2>/dev/null || true
if ! git -C "$ROOT" merge-base --is-ancestor "$HEAD_SHA" origin/main 2>/dev/null; then echo "HEAD $HEAD_SHA is not on origin/main yet. Push first, then publish."; exit 1; fi

# 3) build + verify the package boots (build-portable.sh fails loudly if anything is wrong)
bash "$ROOT/scripts/build-portable.sh" "$OUT"
ZIP="$OUT/$ZIPNAME"; [ -s "$ZIP" ] || { echo "build produced no zip"; exit 1; }
SHA="$(sha256sum "$ZIP" | cut -d' ' -f1)"; printf "%s  %s\n" "$SHA" "$ZIPNAME" > "$OUT/$ZIPNAME.sha256"

# 4) release notes = this version's section of CHANGELOG.md (real notes, not a placeholder) + install + verify
NOTES="$OUT/notes-$VER.md"
python3 - "$ROOT/CHANGELOG.md" "$VER" "$SHA" "$ZIPNAME" "$NOTES" <<'PY'
import sys, re
log, ver, sha, zipname, out = sys.argv[1:6]
text = open(log, encoding='utf-8').read()
m = re.search(r'^## ' + re.escape(ver) + r'\s*\n(.*?)(?=^## |\Z)', text, re.S | re.M)
body = (m.group(1).strip() if m else '(No changelog entry was written for this version.)')
notes = f"""## Xer Browser {ver}

{body}

---

### Install (Windows 64-bit, no installer)
1. Download **{zipname}** below and extract the whole folder (do not run it from inside the zip).
2. Double-click **Xer Browser.exe**.
3. If Windows says "Windows protected your PC": **More info**, then **Run anyway**. The app is not code-signed yet.

### Verify your download
SHA-256: `{sha}`

PowerShell: `Get-FileHash .\\{zipname} -Algorithm SHA256`

This portable build is produced automatically from the tagged source, and its packaged app is started and checked before upload. It is tested on Linux only so far; Windows feedback is welcome in Issues.
"""
open(out, 'w', encoding='utf-8').write(notes)
PY

# 5) create the release (stable, marked latest) pointing at the exact commit we built
python3 - "$TAG" "$HEAD_SHA" "$NOTES" > "$OUT/release.json" <<'PY'
import sys, json
tag, sha, notes = sys.argv[1:4]
print(json.dumps({"tag_name": tag, "target_commitish": sha, "name": "Xer Browser " + tag[1:], "body": open(notes, encoding='utf-8').read(),
                  "draft": False, "prerelease": False, "make_latest": "true"}))
PY
if echo "$REL" | python3 -c "import sys,json;sys.exit(0 if json.load(sys.stdin).get('id') else 1)" 2>/dev/null; then
  RID="$(echo "$REL" | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")"
  curl -s -X PATCH -H "$AUTH" "$API/releases/$RID" -d @"$OUT/release.json" >/dev/null     # release existed without its zip: update it
else
  RESP="$(curl -s -X POST -H "$AUTH" "$API/releases" -d @"$OUT/release.json")"
  RID="$(echo "$RESP" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('id') or '');sys.stderr.write(str(d.get('message') or '') if not d.get('id') else '')")"
  [ -n "$RID" ] || { echo "could not create release: $RESP" | head -c 400; exit 1; }
fi

# 6) upload the zip and its checksum, then verify the public download link really serves the same bytes
for f in "$ZIPNAME:application/zip" "$ZIPNAME.sha256:text/plain"; do
  name="${f%%:*}"; ctype="${f##*:}"
  R="$(curl -s -X POST -H "$AUTH" -H "Content-Type: $ctype" --data-binary @"$OUT/$name" "https://uploads.github.com/repos/$REPO/releases/$RID/assets?name=$name")"
  echo "$R" | python3 -c "import sys,json;d=json.load(sys.stdin);print('uploaded',d.get('name'),d.get('size'),d.get('state')) if d.get('state')=='uploaded' else (print('UPLOAD FAILED',str(d)[:300]) or sys.exit(1))"
done
GOT="$(curl -sL "https://github.com/$REPO/releases/download/$TAG/$ZIPNAME" | sha256sum | cut -d' ' -f1)"
if [ "$GOT" != "$SHA" ]; then echo "VERIFY FAILED: public download hash $GOT != built $SHA"; exit 1; fi
echo "published https://github.com/$REPO/releases/tag/$TAG (download verified, sha256 $SHA)"
