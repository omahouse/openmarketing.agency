#!/usr/bin/env bash
# usage: bash setup.sh <campaign work folder>/clip-kit
# Copies the clip tools there, gives them their own Python packages and writes ./run. Safe to run again.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; kit="${1:?give the folder for the clip kit}"
mkdir -p "$kit"; kit="$(cd "$kit" && pwd)"

find_tool() {                                     # on the PATH, else the copy that OMA's runtime ships
  command -v "$1" 2>/dev/null && return 0
  local d="$here"
  while [ "$d" != "/" ]; do
    for p in "$d"/tools/*/bin/"$1" "$d"/tools/*/"$1" "$d"/.oma/agent-runtime/releases/*/tools/*/bin/"$1" "$d"/.oma/agent-runtime/releases/*/tools/*/"$1"; do
      [ -x "$p" ] && { echo "$p"; return 0; }
    done
    d="$(dirname "$d")"
  done
  for p in "$HOME/.local/bin/$1" /usr/local/bin/"$1"; do [ -x "$p" ] && { echo "$p"; return 0; }; done
  return 1
}

ffmpeg="$(find_tool ffmpeg)" || { echo "MISSING ffmpeg 6 or newer"; exit 1; }
ffprobe="$(dirname "$ffmpeg")/ffprobe"; [ -x "$ffprobe" ] || ffprobe="$(find_tool ffprobe)" || { echo "MISSING ffprobe"; exit 1; }
node="$(find_tool node)" || { echo "MISSING Node.js 22 or newer"; exit 1; }
chromium="${CHROMIUM:-}"; d="$here"                # the browser that draws the scenes: OMA's runtime ships one
while [ -z "$chromium" ] && [ "$d" != "/" ]; do
  for p in "$d"/tools/chromium*/chrome-linux*/chrome "$d"/.oma/agent-runtime/releases/*/tools/chromium*/chrome-linux*/chrome "$d"/tools/chromium*/*/*.app/Contents/MacOS/*; do
    [ -x "$p" ] && { chromium="$p"; break; }
  done
  d="$(dirname "$d")"
done
[ -n "$chromium" ] || chromium="$(command -v chromium || command -v google-chrome || command -v chromium-browser || true)"
limit="$(command -v timeout || true)"
draws() {                                         # what it draws counts, not its exit code: some browsers complain when they close
  [ -n "$chromium" ] || return 1
  local page; page="$(LD_LIBRARY_PATH="$kit/lib" ${limit:+$limit 40} "$chromium" --headless=new --use-mock-keychain --password-store=basic --no-sandbox --disable-gpu --dump-dom "data:text/html,<p>draws</p>" 2>/dev/null || true)"
  case "$page" in *draws*) return 0;; esac; return 1
}
if ! draws && [ -n "$chromium" ] && command -v apt-get >/dev/null && command -v dpkg >/dev/null; then
  # a small server has no libraries for a browser: put them in the kit's own folder, the system stays as it is
  get="$kit/lib/get"; mkdir -p "$get"; need=""
  for so in $(ldd "$chromium" 2>/dev/null | awk '/not found/{print $1}'); do
    case "$so" in
      libnspr4*|libplc4*|libplds4*) need="$need libnspr4";; libnss*|libsmime*|libssl3*) need="$need libnss3";; libatk-bridge*) need="$need libatk-bridge2.0-0 libatk-bridge2.0-0t64";;
      libatk*) need="$need libatk1.0-0 libatk1.0-0t64";; libatspi*) need="$need libatspi2.0-0 libatspi2.0-0t64";; libcups*) need="$need libcups2 libcups2t64";; libasound*) need="$need libasound2 libasound2t64";;
      libgbm*) need="$need libgbm1";; libdrm*) need="$need libdrm2";; libxkbcommon*) need="$need libxkbcommon0";; libXcomposite*) need="$need libxcomposite1";; libXdamage*) need="$need libxdamage1";;
      libXfixes*) need="$need libxfixes3";; libXrandr*) need="$need libxrandr2";; libpango*) need="$need libpango-1.0-0";; libcairo*) need="$need libcairo2";; libdbus*) need="$need libdbus-1-3";;
    esac
  done
  mkdir -p "$get/lists/partial" "$get/cache/archives/partial"; own="-o Dir::State::Lists=$get/lists -o Dir::Cache=$get/cache"; [ -z "$need" ] || apt-get $own -qq update >/dev/null 2>&1 || own=""
  for pkg in $(printf '%s\n' $need | sort -u); do (cd "$get" && { apt-get $own download -qq "$pkg" || apt-get download -qq "$pkg"; } >/dev/null 2>&1) || true; done
  for deb in "$get"/*.deb; do [ -f "$deb" ] && dpkg -x "$deb" "$get/x"; done
  find "$get/x" -name "*.so*" -exec cp -P {} "$kit/lib/" \; 2>/dev/null || true; rm -rf "$get"
fi
note=""; draws || note=" NO SCENES: the browser does not start here, so make the clips without beats and say it in the report"
mkdir -p "$kit/models" "$kit/scenes" "$kit/fonts/sets"
cp "$here"/*.py "$here"/*.json "$here/requirements.txt" "$kit/"; cp "$here"/fonts/sets/* "$kit/fonts/sets/"; cp "$here"/models/*.onnx "$kit/models/"; cp "$here"/scenes/* "$kit/scenes/"
if [ ! -x "$kit/.venv/bin/python" ] || ! cmp -s "$here/requirements.txt" "$kit/.installed"; then
  if uv="$(find_tool uv)"; then
    "$uv" venv -q --allow-existing --python ">=3.10,<3.14" "$kit/.venv" && "$uv" pip install -q --python "$kit/.venv/bin/python" -r "$here/requirements.txt"
  else
    py=""; for v in python3.13 python3.12 python3.11 python3.10; do command -v $v >/dev/null && { py=$v; break; }; done
    [ -n "$py" ] || { echo "MISSING uv, or Python 3.10 to 3.13"; exit 1; }
    "$py" -m venv "$kit/.venv" && "$kit/.venv/bin/pip" install -q -r "$here/requirements.txt"
  fi
  cp "$here/requirements.txt" "$kit/.installed"
fi
cat > "$kit/run" <<RUN
#!/bin/sh
# ./run <tool> [arguments]: one of the clip tools with its own packages
tool="\$1"; shift
if [ -n "\$(find "$here" -type f -newer "$kit/.stamp" 2>/dev/null | head -1)" ]; then
  echo "MISSING the newest clip tools: run bash $here/setup.sh $kit again"; exit 1
fi
CHROMIUM="$chromium" CHROMIUM_LIBS="$kit/lib" PATH="$(dirname "$ffmpeg"):$(dirname "$ffprobe"):$(dirname "$node"):\$PATH" exec "$kit/.venv/bin/python" -I "$kit/\$tool.py" "\$@"
RUN
chmod +x "$kit/run"; touch "$kit/.stamp"
"$kit/.venv/bin/python" -I -c "import cv2, numpy, PIL, scenedetect, fontTools, brotli, yt_dlp, uharfbuzz, freetype"
echo "READY $kit/run ($("$ffmpeg" -version | head -1 | cut -d' ' -f1-3))$note"
