#!/usr/bin/env bash
# Downloads the official native Stockfish 19 binary into .stockfish/ (git-ignored).
# Used only at build time by scripts/precompute.ts; the browser uses the WASM build.
set -euo pipefail
VERSION="sf_19"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/.stockfish"
mkdir -p "$DEST"

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)  ASSET="stockfish-linux-x86-64-universal.tar.gz" ;;
  Linux-aarch64) ASSET="stockfish-linux-arm64-universal.tar.gz" ;;
  *)
    echo "No prebuilt Stockfish 19 asset configured for $(uname -s)-$(uname -m)." >&2
    echo "Download one from https://github.com/official-stockfish/Stockfish/releases/tag/$VERSION" >&2
    echo "and set STOCKFISH_PATH=/path/to/stockfish when running npm run content:analyze." >&2
    exit 1 ;;
esac

URL="https://github.com/official-stockfish/Stockfish/releases/download/$VERSION/$ASSET"
echo "Downloading $URL"
curl -fSL "$URL" -o "$DEST/$ASSET"
tar -xzf "$DEST/$ASSET" -C "$DEST"
rm "$DEST/$ASSET"
BIN="$(find "$DEST" -type f -name 'stockfish-*' ! -name '*.tar.gz' ! -name '*.*' | head -n1)"
[ -n "$BIN" ] || { echo "Could not find the Stockfish binary in $DEST" >&2; exit 1; }
chmod +x "$BIN"
ln -sf "$BIN" "$DEST/sf"
echo "Installed: $("$DEST/sf" quit </dev/null | head -n1 || true)"
echo "Binary: $DEST/sf"
