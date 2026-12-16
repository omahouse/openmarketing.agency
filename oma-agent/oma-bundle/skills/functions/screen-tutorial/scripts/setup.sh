#!/usr/bin/env bash
# Set up the tutorial kit in a work folder, once per campaign and again after an OMA upgrade:
#   bash scripts/setup.sh <campaign work folder>/tutorial-kit            # screen tutorials
#   bash scripts/setup.sh <campaign work folder>/tutorial-kit --motion   # also HyperFrames, for motion-explainer
# It copies the kit's code there (the work files stay: plans, looks, videos, renders, voice, hf), installs the
# packages into that folder, and checks the tools the kit needs on this machine. It never changes the system.
# Exit 3: a tool is missing; the line that starts with MISSING says which one.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dest="${1:?usage: setup.sh <work folder>/tutorial-kit [--motion]}"
motion="${2:-}"

missing=0
need() { command -v "$1" >/dev/null 2>&1 || { echo "MISSING: $1 ($2)"; missing=1; }; }
need node "Node.js 22 or newer"
need npm "comes with Node.js"
need ffmpeg "ffmpeg 6 or newer"
need ffprobe "comes with ffmpeg"
need python3 "Python 3.10 to 3.13, or uv"
[ -z "$motion" ] || need git "only for --motion"
if [ "$missing" = 0 ] && ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
  echo "MISSING: Node.js 22 or newer (this machine has $(node -v))"; missing=1
fi
if [ "$missing" = 0 ] && ! command -v uv >/dev/null 2>&1 &&
   ! python3 -c 'import sys; sys.exit(0 if (3, 10) <= sys.version_info[:2] <= (3, 13) else 1)'; then
  echo "MISSING: Python 3.10 to 3.13, or uv (this machine has $(python3 -V 2>&1))"; missing=1
fi
[ "$missing" = 0 ] || { echo "Install the missing tools on the machine that runs OMA, then run this again."; exit 3; }

mkdir -p "$dest"
cp -R "$here/kit/." "$dest/"
cd "$dest"
mkdir -p plans looks videos renders demos scratch voice sfx

# The kit's own click and whoosh, made from noise (no third-party sound).
[ -f sfx/click.wav ] || ffmpeg -y -v error -f lavfi -i "sine=f=2300:d=0.05" -f lavfi -i "anoisesrc=d=0.05:c=white:a=0.7" \
  -filter_complex "[0][1]amix=inputs=2:weights=1 0.8,highpass=f=1200,lowpass=f=7000,afade=t=in:d=0.002,afade=t=out:st=0.006:d=0.04,volume=1.6" \
  -ar 48000 -ac 2 sfx/click.wav
[ -f sfx/whoosh.wav ] || ffmpeg -y -v error -f lavfi -i "anoisesrc=d=0.6:c=pink:a=0.8" \
  -af "highpass=f=250,lowpass=f=2400,afade=t=in:d=0.28:curve=qsin,afade=t=out:st=0.28:d=0.32:curve=qsin,volume=1.3" \
  -ar 48000 -ac 2 sfx/whoosh.wav

sum() { python3 -c 'import hashlib, sys; print(hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest())' "$1"; }

# Node packages (Argo records, Kokoro is the local voice). Reinstall only when the lock file changed.
if [ "$(cat node_modules/.oma-lock 2>/dev/null)" != "$(sum package-lock.json)" ]; then
  npm ci --no-audit --no-fund
  sum package-lock.json > node_modules/.oma-lock
fi
npx --no-install playwright install chromium

# Python packages (word times, the QA gate, the face check).
if [ "$(cat .venv/.oma-lock 2>/dev/null)" != "$(sum requirements.txt)" ]; then
  rm -rf .venv
  if command -v uv >/dev/null 2>&1; then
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
