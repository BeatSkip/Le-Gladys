#!/usr/bin/env bash
# Create a Gladys VM with libvirt/KVM from the Ubuntu 24.04 cloud image and
# the cloud-init seed ISO (make-seed-iso.sh).
#
# Usage: sudo create-vm-libvirt.sh --seed gladys-seed.iso [--name gladys]
#             [--memory 4096] [--vcpus 2] [--disk 32] [--bridge br0]
# Without --bridge the VM is on the libvirt NAT network: use a bridge to let
# Gladys discover the devices of your LAN (mDNS, Matter, Zigbee over TCP...).
set -euo pipefail

NAME=gladys; MEMORY=4096; VCPUS=2; DISK_GB=32; BRIDGE=""; SEED=""
IMAGE_URL="https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img"
POOL=/var/lib/libvirt/images

while [ $# -gt 0 ]; do
  case "$1" in
    --seed) SEED="$2"; shift 2 ;;
    --name) NAME="$2"; shift 2 ;;
    --memory) MEMORY="$2"; shift 2 ;;
    --vcpus) VCPUS="$2"; shift 2 ;;
    --disk) DISK_GB="$2"; shift 2 ;;
    --bridge) BRIDGE="$2"; shift 2 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done
[ -f "$SEED" ] || { echo "--seed gladys-seed.iso is required (make-seed-iso.sh)" >&2; exit 1; }
command -v virt-install >/dev/null || { echo "Install virt-install (virtinst) and libvirt" >&2; exit 1; }

BASE="$POOL/noble-server-cloudimg-amd64.img"
[ -f "$BASE" ] || curl -fL -o "$BASE" "$IMAGE_URL"
DISK="$POOL/$NAME.qcow2"
qemu-img create -f qcow2 -F qcow2 -b "$BASE" "$DISK" "${DISK_GB}G"
cp "$SEED" "$POOL/$NAME-seed.iso"

NETWORK="network=default,model=virtio"
[ -n "$BRIDGE" ] && NETWORK="bridge=$BRIDGE,model=virtio"

virt-install \
  --name "$NAME" --memory "$MEMORY" --vcpus "$VCPUS" \
  --os-variant ubuntu24.04 \
  --disk "path=$DISK,format=qcow2,bus=virtio" \
  --disk "path=$POOL/$NAME-seed.iso,device=cdrom" \
  --network "$NETWORK" \
  --graphics none --noautoconsole --import
echo "VM $NAME created. Follow the install with: virsh console $NAME (then: tail -f /var/log/gladys-install.log)"
