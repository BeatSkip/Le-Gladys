#!/usr/bin/env bash
# Build a cloud-init "cidata" seed ISO that installs Gladys on first boot.
# Attach it as a CD-ROM to a VM created from an Ubuntu 24.04 / Debian 12
# cloud image (see README.md).
#
# Usage: make-seed-iso.sh [--ssh-key ~/.ssh/id_ed25519.pub] [--password secret]
#                         [--tz Europe/Paris] [--repo URL] [--ref BRANCH] [--out gladys-seed.iso]
# Needs: cloud-localds (cloud-image-utils) or genisoimage/xorriso, and openssl.
set -euo pipefail
cd "$(dirname "$0")"

SSH_KEY_FILE=""
PASSWORD=""
TZ_NAME="Europe/Paris"
REPO_URL="https://github.com/BeatSkip/Le-Gladys.git"
REPO_REF="feat/mistral-replace-gladys-plus"
OUT="gladys-seed.iso"

while [ $# -gt 0 ]; do
  case "$1" in
    --ssh-key) SSH_KEY_FILE="$2"; shift 2 ;;
    --password) PASSWORD="$2"; shift 2 ;;
    --tz) TZ_NAME="$2"; shift 2 ;;
    --repo) REPO_URL="$2"; shift 2 ;;
    --ref) REPO_REF="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

[ -n "$SSH_KEY_FILE" ] || [ -n "$PASSWORD" ] || { echo "Give --ssh-key and/or --password to be able to log in" >&2; exit 1; }

SSH_KEY="ssh-ed25519 AAAA-no-key-given"
[ -n "$SSH_KEY_FILE" ] && SSH_KEY="$(head -n1 "$SSH_KEY_FILE")"
if [ -n "$PASSWORD" ]; then
  HASH="$(openssl passwd -6 "$PASSWORD")"
  LOCK=false; PWAUTH=true
else
  HASH='*'; LOCK=true; PWAUTH=false
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
esc() { printf '%s' "$1" | sed -e 's/[\/&|]/\\&/g'; }
sed -e "s|__TIMEZONE__|$(esc "$TZ_NAME")|g" \
    -e "s|__PASSWORD_HASH__|'$(esc "$HASH")'|" \
    -e "s|__LOCK_PASSWORD__|$LOCK|" \
    -e "s|__SSH_PWAUTH__|$PWAUTH|" \
    -e "s|__SSH_KEY__|$(esc "$SSH_KEY")|" \
    -e "s|__REPO__|$(esc "$REPO_URL")|g" \
    -e "s|__REF__|$(esc "$REPO_REF")|g" \
    user-data.yaml > "$WORK/user-data"
printf 'instance-id: gladys-%s\nlocal-hostname: gladys\n' "$(date +%s)" > "$WORK/meta-data"

if command -v cloud-localds >/dev/null 2>&1; then
  cloud-localds "$OUT" "$WORK/user-data" "$WORK/meta-data"
elif command -v genisoimage >/dev/null 2>&1; then
  genisoimage -quiet -output "$OUT" -volid cidata -joliet -rock "$WORK/user-data" "$WORK/meta-data"
elif command -v xorriso >/dev/null 2>&1; then
  xorriso -as mkisofs -quiet -output "$OUT" -volid cidata -joliet -rock "$WORK/user-data" "$WORK/meta-data"
else
  echo "Install cloud-image-utils, genisoimage or xorriso" >&2; exit 1
fi
echo "Seed ISO written to $OUT"
