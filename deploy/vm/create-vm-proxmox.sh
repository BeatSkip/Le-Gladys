#!/usr/bin/env bash
# Create a Gladys VM on Proxmox VE (7.2+) in one command, from the Proxmox
# host shell. Self-contained: it can be run straight from GitHub.
#
#   bash create-vm-proxmox.sh --ssh-key /root/.ssh/id_ed25519.pub
#
# Options:
#   --vmid N             VM id (default: next free id)
#   --name NAME          VM name (default: gladys)
#   --storage ID         disk + cloud-init storage (default: local-lvm)
#   --snippets ID        storage holding the cloud-init snippet (default: local,
#                        the "snippets" content type is enabled on it if needed)
#   --bridge vmbrN       network bridge on your LAN (default: vmbr0)
#   --vlan TAG           VLAN tag of the network interface
#   --cores N            vCPUs (default: 2)
#   --memory MB          RAM (default: 4096)
#   --disk GB            disk size (default: 32)
#   --usb VENDOR:PRODUCT pass a USB device (Zigbee/Z-Wave dongle) through, repeatable
#   --ssh-key FILE       public key allowed to log in as "gladys"
#   --password PASS      password of the "gladys" user (console/SSH)
#   --tz ZONE            timezone (default: the one of the Proxmox host)
#   --repo URL --ref BRANCH   sources to build Gladys from
#   --no-start           create the VM without starting it
set -euo pipefail

VMID=""; NAME=gladys; STORAGE=local-lvm; SNIPPETS=local; BRIDGE=vmbr0; VLAN=""
CORES=2; MEMORY=4096; DISK_GB=32; USB_DEVICES=(); SSH_KEY_FILE=""; PASSWORD=""
TZ_NAME="$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || echo Europe/Paris)"
REPO_URL="https://github.com/BeatSkip/Le-Gladys.git"
REPO_REF="feat/mistral-replace-gladys-plus"
START=1
IMAGE_URL="https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img"
IMAGE_DIR=/var/lib/vz/template/cache

log() { printf '\033[1;34m[gladys]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[gladys]\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --vmid) VMID="$2"; shift 2 ;;
    --name) NAME="$2"; shift 2 ;;
    --storage) STORAGE="$2"; shift 2 ;;
    --snippets) SNIPPETS="$2"; shift 2 ;;
    --bridge) BRIDGE="$2"; shift 2 ;;
    --vlan) VLAN="$2"; shift 2 ;;
    --cores) CORES="$2"; shift 2 ;;
    --memory) MEMORY="$2"; shift 2 ;;
    --disk) DISK_GB="$2"; shift 2 ;;
    --usb) USB_DEVICES+=("$2"); shift 2 ;;
    --ssh-key) SSH_KEY_FILE="$2"; shift 2 ;;
    --password) PASSWORD="$2"; shift 2 ;;
    --tz) TZ_NAME="$2"; shift 2 ;;
    --repo) REPO_URL="$2"; shift 2 ;;
    --ref) REPO_REF="$2"; shift 2 ;;
    --no-start) START=0; shift ;;
    -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
    *) die "Unknown option: $1" ;;
  esac
done

command -v qm >/dev/null || die "Run this on a Proxmox VE host"
[ "$(id -u)" -eq 0 ] || die "Run as root"
[ -n "$SSH_KEY_FILE" ] || [ -n "$PASSWORD" ] || die "Give --ssh-key and/or --password to be able to log in"
[ -z "$SSH_KEY_FILE" ] || [ -f "$SSH_KEY_FILE" ] || die "SSH key not found: $SSH_KEY_FILE"
[ -n "$VMID" ] || VMID="$(pvesh get /cluster/nextid)"
qm status "$VMID" >/dev/null 2>&1 && die "VM $VMID already exists"

# the cloud-init snippet needs a file storage with the "snippets" content type
SNIPPETS_PATH="$(pvesm path "$SNIPPETS:snippets/probe" 2>/dev/null | sed 's|/probe$||')" \
  || die "Storage $SNIPPETS cannot hold snippets (use --snippets with a directory storage)"
CONTENT="$(pvesh get "/storage/$SNIPPETS" --output-format json | sed -n 's/.*"content":"\([^"]*\)".*/\1/p')"
case ",$CONTENT," in
  *,snippets,*) ;;
  *) log "Enabling the snippets content type on storage $SNIPPETS"
     pvesm set "$SNIPPETS" --content "${CONTENT:+$CONTENT,}snippets" ;;
esac
mkdir -p "$SNIPPETS_PATH"

log "Downloading the Ubuntu 24.04 cloud image (cached)"
mkdir -p "$IMAGE_DIR"
IMAGE="$IMAGE_DIR/noble-server-cloudimg-amd64.img"
if [ ! -f "$IMAGE" ] || [ -n "$(find "$IMAGE" -mtime +30 2>/dev/null)" ]; then
  curl -fL --progress-bar -o "$IMAGE.part" "$IMAGE_URL" && mv "$IMAGE.part" "$IMAGE"
fi

log "Writing the cloud-init user-data"
SSH_KEY=""
[ -n "$SSH_KEY_FILE" ] && SSH_KEY="$(head -n1 "$SSH_KEY_FILE")"
if [ -n "$PASSWORD" ]; then
  HASH="$(openssl passwd -6 "$PASSWORD")"; LOCK=false; PWAUTH=true
else
  HASH='*'; LOCK=true; PWAUTH=false
fi
SNIPPET="gladys-$VMID.yaml"
{
  echo '#cloud-config'
  echo "hostname: $NAME"
  echo "timezone: $TZ_NAME"
  echo 'users:'
  echo '  - name: gladys'
  echo '    groups: [sudo]'
  echo '    shell: /bin/bash'
  echo '    sudo: ALL=(ALL) NOPASSWD:ALL'
  echo "    lock_passwd: $LOCK"
  echo "    passwd: '$HASH'"
  if [ -n "$SSH_KEY" ]; then
    echo '    ssh_authorized_keys:'
    echo "      - $SSH_KEY"
  fi
  echo "ssh_pwauth: $PWAUTH"
  echo 'package_update: true'
  echo 'packages: [git, curl, qemu-guest-agent]'
  echo 'runcmd:'
  echo '  - systemctl enable --now qemu-guest-agent || true'
  echo "  - git clone --depth 1 --branch '$REPO_REF' '$REPO_URL' /opt/gladys/src"
  echo "  - bash /opt/gladys/src/deploy/vm/install.sh --src /opt/gladys/src --repo '$REPO_URL' --ref '$REPO_REF' --tz '$TZ_NAME' > /var/log/gladys-install.log 2>&1"
  echo "final_message: 'Gladys install finished after \$UPTIME s, see /var/log/gladys-install.log'"
} > "$SNIPPETS_PATH/$SNIPPET"
chmod 600 "$SNIPPETS_PATH/$SNIPPET"

NET="virtio,bridge=$BRIDGE"
[ -n "$VLAN" ] && NET="$NET,tag=$VLAN"

log "Creating VM $VMID ($NAME): $CORES vCPU, $MEMORY MB, $DISK_GB GB on $STORAGE"
qm create "$VMID" --name "$NAME" --ostype l26 --machine q35 --cpu host \
  --cores "$CORES" --memory "$MEMORY" --net0 "$NET" \
  --scsihw virtio-scsi-single --agent enabled=1 --serial0 socket --vga serial0 \
  --onboot 1 --tags gladys
qm set "$VMID" --scsi0 "$STORAGE:0,import-from=$IMAGE,discard=on,ssd=1,iothread=1" >/dev/null
qm resize "$VMID" scsi0 "${DISK_GB}G" >/dev/null
qm set "$VMID" --ide2 "$STORAGE:cloudinit" --boot order=scsi0 --ipconfig0 ip=dhcp \
  --cicustom "user=$SNIPPETS:snippets/$SNIPPET" >/dev/null
i=0
for usb in "${USB_DEVICES[@]}"; do
  qm set "$VMID" "--usb$i" "host=$usb,usb3=1" >/dev/null
  i=$((i + 1))
done

if [ "$START" -eq 1 ]; then
  qm start "$VMID"
  log "VM $VMID started. The first boot installs Docker and builds Gladys (10-20 min)."
  log "Follow it: qm terminal $VMID  (then: tail -f /var/log/gladys-install.log)"
  log "The IP shows in the VM summary once the guest agent runs; open http://<ip> to create your account."
else
  log "VM $VMID created, start it with: qm start $VMID"
fi
