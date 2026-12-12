#!/usr/bin/env bash
# Gladys (Mistral edition) installer for a Linux VM.
#
# Installs Docker, builds the Gladys image from this repository (front + server)
# and runs it with Docker Compose, the same way the official image runs
# (host network, privileged, data in /var/lib/gladysassistant).
#
# Supported: Debian 12/13, Ubuntu 22.04/24.04 (amd64 or arm64), 2 vCPU / 2 GB RAM
# minimum (4 GB recommended for the image build), 16 GB disk.
#
# Usage (as root):
#   install.sh [--repo URL] [--ref BRANCH] [--tz Europe/Paris] [--port 80] [--src DIR]
# Re-run the same command to update: it pulls the branch and rebuilds.
set -euo pipefail

REPO_URL="https://github.com/BeatSkip/Le-Gladys.git"
REPO_REF="feat/mistral-replace-gladys-plus"
TZ_NAME="$(cat /etc/timezone 2>/dev/null || echo Europe/Paris)"
SERVER_PORT=80
INSTALL_DIR=/opt/gladys
SRC_DIR=""
IMAGE_TAG="gladys-local:latest"
DATA_DIR=/var/lib/gladysassistant

log() { printf '\033[1;34m[gladys]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[gladys]\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO_URL="$2"; shift 2 ;;
    --ref) REPO_REF="$2"; shift 2 ;;
    --tz) TZ_NAME="$2"; shift 2 ;;
    --port) SERVER_PORT="$2"; shift 2 ;;
    --src) SRC_DIR="$2"; shift 2 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) die "Unknown option: $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Run as root (sudo $0 ...)"
case "$SERVER_PORT" in ''|*[!0-9]*) die "--port must be a number" ;; esac
[ -e "/usr/share/zoneinfo/$TZ_NAME" ] || die "Unknown timezone: $TZ_NAME"

. /etc/os-release
case "${ID:-}" in
  debian|ubuntu) ;;
  *) die "Unsupported distribution: ${PRETTY_NAME:-unknown} (Debian or Ubuntu required)" ;;
esac

log "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl git >/dev/null

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  log "Installing Docker Engine and the Compose plugin (download.docker.com)"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi
systemctl enable --now docker >/dev/null

# Gladys controls the host through D-Bus (reboot/shutdown, Bluetooth)
apt-get install -y -qq dbus bluez >/dev/null 2>&1 || true

mkdir -p "$INSTALL_DIR" "$DATA_DIR"

if [ -z "$SRC_DIR" ]; then
  SRC_DIR="$INSTALL_DIR/src"
  if [ -d "$SRC_DIR/.git" ]; then
    log "Updating sources ($REPO_REF)"
    git -C "$SRC_DIR" fetch --depth 1 origin "$REPO_REF"
    git -C "$SRC_DIR" checkout -q -B "$REPO_REF" FETCH_HEAD
  else
    log "Cloning $REPO_URL ($REPO_REF)"
    git clone --depth 1 --branch "$REPO_REF" "$REPO_URL" "$SRC_DIR"
  fi
fi
[ -f "$SRC_DIR/docker/Dockerfile.buildx" ] || die "$SRC_DIR is not a Gladys source tree"

log "Building the web interface (in a node:24 container)"
docker run --rm -v "$SRC_DIR:/src" -w /src/front node:24-slim \
  sh -c "npm ci --no-audit --no-fund && npm run build"
rm -rf "$SRC_DIR/static"
cp -r "$SRC_DIR/front/build" "$SRC_DIR/static"

log "Building the Gladys image ($IMAGE_TAG), this takes a while"
docker build -f "$SRC_DIR/docker/Dockerfile.buildx" -t "$IMAGE_TAG" "$SRC_DIR"

log "Writing $INSTALL_DIR/docker-compose.yml"
cat > "$INSTALL_DIR/docker-compose.yml" <<COMPOSE
services:
  gladys:
    image: ${IMAGE_TAG}
    container_name: gladys
    restart: always
    privileged: true
    network_mode: host
    cgroup: host
    logging:
      driver: 'json-file'
      options:
        max-size: 10m
    environment:
      NODE_ENV: production
      SQLITE_FILE_PATH: ${DATA_DIR}/gladys-production.db
      SERVER_PORT: ${SERVER_PORT}
      TZ: ${TZ_NAME}
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ${DATA_DIR}:${DATA_DIR}
      - /dev:/dev
      - /run/udev:/run/udev:ro
      - /run/dbus:/run/dbus:ro
COMPOSE

log "Starting Gladys"
docker compose -f "$INSTALL_DIR/docker-compose.yml" up -d --remove-orphans

# one command to update later
cat > /usr/local/bin/gladys-update <<UPDATE
#!/usr/bin/env bash
exec bash "$SRC_DIR/deploy/vm/install.sh" --repo "$REPO_URL" --ref "$REPO_REF" --tz "$TZ_NAME" --port "$SERVER_PORT"
UPDATE
chmod +x /usr/local/bin/gladys-update

docker image prune -f >/dev/null 2>&1 || true

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
PORT_SUFFIX=""
[ "$SERVER_PORT" = "80" ] || PORT_SUFFIX=":$SERVER_PORT"
log "Done. Open http://${IP:-<vm-ip>}${PORT_SUFFIX} to create your account."
log "Then add your Mistral API key in Integrations > Mistral AI. Update later with: sudo gladys-update"
