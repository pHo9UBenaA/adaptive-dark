#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
  minimum) index=0 ;;
  upper) index=1 ;;
  *) echo 'Unknown browser boundary: use minimum or upper.' >&2; exit 2 ;;
esac
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) platform=linux64; binary=chrome ;;
  Darwin-arm64) platform=mac-arm64; binary='Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' ;;
  MINGW*-x86_64) platform=win64; binary=chrome.exe ;;
  *) echo 'Unsupported Chrome platform' >&2; exit 2 ;;
esac
lock=$(node -e '
 const entries=Object.entries(require("./test/browser/chrome-checksums.json"));
 const [version,platforms]=entries[process.argv[1]];
 console.log(version,platforms[process.argv[2]]);
' "$index" "$platform")
read -r version expected <<< "$lock"
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ && $expected =~ ^[a-f0-9]{64}$ ]] || exit 1
mkdir -p .cache
work=$(mktemp -d .cache/browser.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
archive=${2:-$work/chrome.zip}
if [[ $# -lt 2 ]]; then
  curl -fsS --retry 2 --max-time 300 "https://storage.googleapis.com/chrome-for-testing-public/$version/$platform/chrome-$platform.zip" -o "$archive"
fi
actual=$(node -e 'const hash=require("node:crypto").createHash("sha256"); process.stdin.on("data", b=>hash.update(b)).on("end",()=>console.log(hash.digest("hex")))' < "$archive")
if [[ $actual != "$expected" ]]; then
  echo "Chrome $version $platform SHA-256 mismatch" >&2
  exit 1
fi
unzip -q "$archive" -d "$work"
export CHROME_MAJOR="${version%%.*}"
export CHROME_EXECUTABLE_PATH
CHROME_EXECUTABLE_PATH=$(node -p 'require("node:path").resolve(process.argv[1])' "$work/chrome-$platform/$binary")
pnpm exec playwright test
