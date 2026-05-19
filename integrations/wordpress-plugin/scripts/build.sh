#!/usr/bin/env bash
# Build a versioned .zip of the MatrixCORE WP-plugin med SHA256-checksum.
#
# Bruk:
#   bash integrations/wordpress-plugin/scripts/build.sh [output-dir]
#
# Output: <output-dir>/matrixcore-<version>.zip + .sha256-fil.
# Versjons-nummer leses fra pluginets header (`Version:` i matrixcore.php).
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR_RAW="${1:-$PLUGIN_DIR/dist}"
mkdir -p "$OUT_DIR_RAW"
OUT_DIR="$(cd "$OUT_DIR_RAW" && pwd)"
PLUGIN_SLUG="matrixcore"

VERSION="$(grep -E '^[[:space:]]*\*[[:space:]]*Version:' "$PLUGIN_DIR/matrixcore.php" \
    | head -n1 | sed -E 's/.*Version:[[:space:]]*([0-9A-Za-z.+-]+).*/\1/')"

if [[ -z "$VERSION" ]]; then
    echo "Klarte ikke å lese plugin-versjon fra matrixcore.php" >&2
    exit 1
fi

mkdir -p "$OUT_DIR"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

DEST="$STAGE/$PLUGIN_SLUG"
mkdir -p "$DEST"

# Kopier alt unntatt dist/, scripts/, .git-rester og *.zip.
# Bruker tar for å holde seg portabel uten rsync.
( cd "$PLUGIN_DIR" && tar -cf - \
    --exclude='./dist' \
    --exclude='./scripts' \
    --exclude='./.git*' \
    --exclude='*.zip' \
    --exclude='*.sha256' \
    --exclude='./node_modules' \
    . ) | ( cd "$DEST" && tar -xf - )

ZIP_NAME="${PLUGIN_SLUG}-${VERSION}.zip"
ZIP_PATH="$OUT_DIR/$ZIP_NAME"
rm -f "$ZIP_PATH"
( cd "$STAGE" && zip -rq "$ZIP_PATH" "$PLUGIN_SLUG" )

# Checksum
( cd "$OUT_DIR" && sha256sum "$ZIP_NAME" > "${ZIP_NAME}.sha256" )

echo "Bygget: $ZIP_PATH"
echo "SHA256: $(cat "$OUT_DIR/${ZIP_NAME}.sha256")"
