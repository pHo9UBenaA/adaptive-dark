#!/usr/bin/env bash
set -euo pipefail
rm -f -- dist.zip
pnpm run build
cp LICENSE dist/LICENSE
cp node_modules/preact/LICENSE dist/PREACT-LICENSE
work=$(mktemp -d .package.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
(cd dist && zip -qr9 -X -D "../$work/extension.zip" . -x '*.DS_Store')
unzip -q "$work/extension.zip" -d "$work/extension"
(cd "$work/extension" && node --test ../../test/integration/package.mts)
mv "$work/extension.zip" dist.zip
