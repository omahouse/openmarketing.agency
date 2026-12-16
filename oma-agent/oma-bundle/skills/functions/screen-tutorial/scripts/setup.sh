#!/usr/bin/env bash
# Set up the tutorial kit in a work folder, once per campaign and again after an OMA upgrade:
#   bash scripts/setup.sh <campaign work folder>/tutorial-kit            # screen tutorials
#   bash scripts/setup.sh <campaign work folder>/tutorial-kit --motion   # also HyperFrames, for motion-explainer
# It copies the kit's code there (the work files stay: plans, looks, videos, renders, voice, hf), installs the
# packages into that folder, starts the browser once, and checks the tools the kit needs on this machine.
# It never changes the system. It writes kit.env.json: the tool paths it found, which every kit command uses
# (lib/env.mjs, qa.py), so a later command does not depend on the terminal's PATH.
# Exit 3: a tool is missing; the line that starts with MISSING says which one.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dest="${1:?usage: setup.sh <work folder>/tutorial-kit [--motion]}"
motion="${2:-}"

# ---------- OMA's own tools first: an agent's PATH can put an old system node before OMA's npm
# (npm 12 refuses node 22), and OMA ships a pinned node, npm, ffmpeg and uv in its runtime tools folder.
tools="" kit_path=()
if command -v hermes >/dev/null 2>&1; then
  envj="$(hermes pm env node npm ffmpeg chromium 2>/dev/null || true)"
  tools="$(printf '%s\n' "$envj" | sed -n 's/^[[:space:]]*"PLAYWRIGHT_BROWSERS_PATH":[[:space:]]*"\([^"]*\)".*/\1/p')"
  p="$(printf '%s\n' "$envj" | sed -n 's/^[[:space:]]*"PATH":[[:space:]]*"\([^"]*\)".*/\1/p')"
  [ -z "$p" ] || IFS=: read -r -a kit_path <<< "$p"
fi
if [ -z "$tools" ]; then  # no hermes on PATH: the tools folder of OMA's npm, or the default one
  npm_at="$(command -v npm 2>/dev/null || true)"
  for c in "${npm_at:+$(dirname "$(dirname "$(dirname "$npm_at")")")}" "$HOME/.hermes/tools"; do
    [ -n "$c" ] && ls -d "$c"/node-*/bin >/dev/null 2>&1 && { tools="$c"; break; }
  done
fi
newest() { ls -d $1 2>/dev/null | sort -V | tail -1; }
if [ -n "$tools" ] && [ "${#kit_path[@]}" = 0 ]; then
  for t in ffmpeg npm node; do  # the tool is in <tool>-<version>/bin, or (ffmpeg on macOS) in the folder itself
    for pat in "$tools/$t-*/bin" "$tools/$t-*"; do d="$(newest "$pat")"; [ -n "$d" ] && [ -x "$d/$t" ] && { kit_path+=("$d"); break; }; done
  done
fi
# uv makes the Python 3.11 venv when the system Python is too new (3.14) or missing; OMA ships it but not on PATH
uv_at="$(command -v uv 2>/dev/null || true)"
if [ -z "$uv_at" ]; then
  cands=()
  if [ -n "$tools" ]; then u="$(newest "$tools/uv-*")"; [ -z "$u" ] || cands+=("$u/uv" "$u/bin/uv"); fi
  cands+=("$HOME/.local/bin/uv")
  h="$(command -v hermes 2>/dev/null || true)"; [ -z "$h" ] || cands+=("$(dirname "$h")/uv")
  for c in "${cands[@]}"; do [ -x "$c" ] && { uv_at="$c"; break; }; done
fi
[ "${#kit_path[@]}" = 0 ] || export PATH="$(IFS=:; echo "${kit_path[*]}"):$PATH"
[ -z "$uv_at" ] || export PATH="$(dirname "$uv_at"):$PATH"

missing=0
need() { command -v "$1" >/dev/null 2>&1 || { echo "MISSING: $1 ($2)"; missing=1; }; }
need node "Node.js 22 or newer"
need npm "comes with Node.js"
need ffmpeg "ffmpeg 6 or newer"
need ffprobe "comes with ffmpeg (OMA's ffmpeg has no ffprobe: install the system ffmpeg package)"
[ -n "$uv_at" ] || need python3 "Python 3.10 to 3.13, or uv"
[ -z "$motion" ] || need git "only for --motion"
if [ "$missing" = 0 ] && ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
  echo "MISSING: Node.js 22 or newer (this machine has $(node -v))"; missing=1
fi
if [ "$missing" = 0 ] && [ -z "$uv_at" ] &&
   ! python3 -c 'import sys; sys.exit(0 if (3, 10) <= sys.version_info[:2] <= (3, 13) else 1)'; then
  echo "MISSING: Python 3.10 to 3.13, or uv (this machine has $(python3 -V 2>&1); OMA's runtime tools have uv: is OMA installed?)"; missing=1
fi
for lock in "$here/kit/package-lock.json" ${motion:+"$here/kit/motion/package-lock.json"}; do
  [ -f "$lock" ] || { echo "MISSING: $lock (the kit's own lock file: reinstall or update OMA; do not run npm install by hand)"; missing=1; }
done
[ "$missing" = 0 ] || { echo "Install the missing tools on the machine that runs OMA, then run this again."; exit 3; }

# memory: a render needs about 2 GB next to the agent, the app under test and (on a dev stack) a 4 GB dev console
mem_gb="$( { [ -r /proc/meminfo ] && awk '/^MemTotal:/ { printf "%d", $2 / 1048576 }' /proc/meminfo; } ||
           { sysctl -n hw.memsize 2>/dev/null | awk '{ printf "%d", $1 / 1073741824 }'; } || echo 0)"
if [ "${mem_gb:-0}" -gt 0 ] && [ "$mem_gb" -lt 12 ]; then
  echo "warn: this machine has ${mem_gb} GB of memory. Renders cap ffmpeg at 2 threads (TUT_FFMPEG_THREADS) and need about 2 GB free;"
  echo "      render one format at a time, and use 16 GB when a dev console runs on the same machine."
fi

mkdir -p "$dest"
cp -R "$here/kit/." "$dest/"
chmod +x "$dest/bin/"* 2>/dev/null || true
cd "$dest"
mkdir -p plans looks videos renders demos scratch voice sfx

# The kit's own click and whoosh, made from noise (no third-party sound).
[ -f sfx/click.wav ] || ffmpeg -y -v error -f lavfi -i "sine=f=2300:d=0.05" -f lavfi -i "anoisesrc=d=0.05:c=white:a=0.7" \
  -filter_complex "[0][1]amix=inputs=2:weights=1 0.8,highpass=f=1200,lowpass=f=7000,afade=t=in:d=0.002,afade=t=out:st=0.006:d=0.04,volume=1.6" \
  -ar 48000 -ac 2 sfx/click.wav
[ -f sfx/whoosh.wav ] || ffmpeg -y -v error -f lavfi -i "anoisesrc=d=0.6:c=pink:a=0.8" \
  -af "highpass=f=250,lowpass=f=2400,afade=t=in:d=0.28:curve=qsin,afade=t=out:st=0.28:d=0.32:curve=qsin,volume=1.3" \
  -ar 48000 -ac 2 sfx/whoosh.wav

sum() { { sha256sum "$1" 2>/dev/null || shasum -a 256 "$1"; } | cut -d' ' -f1; }

# Node packages (Argo records, Kokoro is the local voice). Reinstall only when the lock file changed.
# package.json "allowScripts" lets npm 12 run the install scripts of onnxruntime-node and sharp (Kokoro needs them).
if [ "$(cat node_modules/.oma-lock 2>/dev/null)" != "$(sum package-lock.json)" ]; then
  npm ci --no-audit --no-fund
  sum package-lock.json > node_modules/.oma-lock
fi

# Playwright's own Chromium, in Playwright's own cache (never in OMA's tools folder: OMA's clean-up owns that one).
case "$(uname -s)" in Darwin) browsers="$HOME/Library/Caches/ms-playwright" ;; *) browsers="${XDG_CACHE_HOME:-$HOME/.cache}/ms-playwright" ;; esac
export PLAYWRIGHT_BROWSERS_PATH="$browsers"
node_modules/.bin/playwright install chromium
# Start it once: a browser that cannot start fails every take later. On a server without the NSS libraries,
# use a copy that another installed browser brings (Firefox, Thunderbird) when there is one.
ld_extra=""
try_browser() { local ld="${LD_LIBRARY_PATH:-}"; [ -z "$1" ] || ld="$1${ld:+:$ld}"
  LD_LIBRARY_PATH="$ld" TMPDIR=/tmp node -e "require('playwright').chromium.launch().then(b => b.close()).catch(e => { console.error(String(e.message).split('\n').slice(0, 6).join('\n')); process.exit(1) })"; }
if ! err="$(try_browser "" 2>&1)"; then
  libs="$(printf '%s' "$err" | grep -o 'lib[A-Za-z0-9_+-]*\.so[.0-9]*' | sort -u | tr '\n' ' ')"
  if [ "$(uname -s)" = Linux ] && [ -n "$libs" ]; then
    for d in /usr/lib/firefox /usr/lib/thunderbird /usr/lib64/firefox /usr/lib/firefox-esr /opt/firefox /snap/firefox/current/usr/lib/firefox; do
      [ -f "$d/libnss3.so" ] || continue
      if try_browser "$d" >/dev/null 2>&1; then ld_extra="$d"; echo "Chromium starts with the NSS libraries of $d (kit.env.json keeps this)."; break; fi
    done
  fi
  if [ -z "$ld_extra" ]; then
    echo "$err" | head -6
    if [ -n "$libs" ]; then echo "MISSING: ${libs}(system packages, e.g. apt install libnss3 libnspr4; Chromium does not start without them)"
    else echo "MISSING: a Chromium that starts (see the error above)"; fi
    exit 3
  fi
fi

# What every kit command uses later (lib/env.mjs, qa.py, frames.py), whatever the terminal's PATH is.
node -e '
const [, file, browsers, ld, ...p] = process.argv;
require("fs").writeFileSync(file, JSON.stringify({ path: p.filter(Boolean), browsers, ldLibraryPath: ld || undefined }, null, 1) + "\n");
' kit.env.json "$browsers" "$ld_extra" ${kit_path[@]+"${kit_path[@]}"} ${uv_at:+"$(dirname "$uv_at")"}

# Python packages (word times, the QA gate, the face check).
if [ "$(cat .venv/.oma-lock 2>/dev/null)" != "$(sum requirements.txt)" ]; then
  rm -rf .venv
  if [ -n "$uv_at" ]; then
    uv venv --quiet --python 3.11 .venv
    uv pip install --quiet --python .venv/bin/python -r requirements.txt
  else
    python3 -m venv .venv
    .venv/bin/pip install --quiet -r requirements.txt
  fi
  sum requirements.txt > .venv/.oma-lock
fi

if [ "$motion" = "--motion" ]; then
  (
    cd motion
    if [ "$(cat node_modules/.oma-lock 2>/dev/null)" != "$(sum package-lock.json)" ]; then
      npm ci --no-audit --no-fund
      sum package-lock.json > node_modules/.oma-lock
    fi
    # The HyperFrames guides (its own agent skills, Apache-2.0) for the installed version, without the rest of the repository.
    v="$(node -p 'require("./node_modules/hyperframes/package.json").version')"
    if [ "$(cat hf-skills/.version 2>/dev/null)" != "$v" ]; then
      tmp="$(mktemp -d)"
      git -c advice.detachedHead=false clone --quiet --depth 1 --branch "v$v" --filter=blob:none --sparse https://github.com/heygen-com/hyperframes "$tmp/hf"
      git -C "$tmp/hf" sparse-checkout set skills/hyperframes skills/hyperframes-cli skills/hyperframes-registry skills/media-use skills/style-sampling
      rm -rf hf-skills && mkdir -p hf-skills
      cp -R "$tmp/hf/skills/." hf-skills/
      cp "$tmp/hf/LICENSE" hf-skills/LICENSE 2>/dev/null || true
      echo "$v" > hf-skills/.version
      rm -rf "$tmp"
    fi
  )
fi

echo "ready: $(pwd) (node $(node -v), $(ffmpeg -version | head -1 | cut -d' ' -f1-3), $(.venv/bin/python -V))"
echo "The first take downloads the speech models once (Kokoro about 90 MB, Whisper small about 470 MB)."
