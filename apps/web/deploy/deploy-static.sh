#!/usr/bin/env bash
# Deploy Deck as a static path next to an existing Remote Server origin.
#
#   apps/web/deploy/deploy-static.sh <user@host> <remote-dir> [base]
#
# Example (same layout as the Caddy snippet in this directory):
#   pnpm --filter './packages/**' -r build
#   apps/web/deploy/deploy-static.sh root@dsh.example.com /srv/deck /deck/
#
# The script only adds/replaces files under the given directory; it never
# deletes the directory itself. Old hashed assets are left in place and can be
# pruned manually once the new index.html is live.
set -euo pipefail

TARGET="${1:-}"
REMOTE_DIR="${2:-}"
BASE="${3:-/deck/}"

if [[ -z "$TARGET" || -z "$REMOTE_DIR" ]]; then
  echo "usage: $0 <user@host> <remote-dir> [base]" >&2
  exit 1
fi
case "$REMOTE_DIR" in
  /) echo "refusing to deploy into /" >&2; exit 1 ;;
  /*) ;;
  *) echo "remote-dir must be an absolute path" >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT"

echo "[deck] building with base ${BASE}"
DECK_BASE="$BASE" pnpm --filter @dsh-remote/deck build

echo "[deck] uploading dist -> ${TARGET}:${REMOTE_DIR}"
tar -C apps/web/dist -czf - . | ssh "$TARGET" \
  "mkdir -p '${REMOTE_DIR}' && tar -xzf - -C '${REMOTE_DIR}' && find '${REMOTE_DIR}' -name '._*' -delete"

echo "[deck] done. Reload the reverse proxy if its config changed."
echo "       https://<host>${BASE%/}/"
