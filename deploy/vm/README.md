# Gladys in a Linux VM

Gladys runs as a Docker container on a small Debian/Ubuntu VM: the same layout as
the official image (host network, privileged, data in `/var/lib/gladysassistant`),
but the image is built from this repository on first boot.

| File | Use |
| --- | --- |
| `create-vm-proxmox.sh` | One command on the Proxmox host: creates and boots a ready VM |
| `install.sh` | Installer for any existing Debian 12/13 or Ubuntu 22.04/24.04 VM (also the updater) |
| `make-seed-iso.sh` + `user-data.yaml` | cloud-init seed ISO for other hypervisors (VMware, Hyper-V, VirtualBox...) |
| `create-vm-libvirt.sh` | Same as the Proxmox script, for libvirt/KVM hosts |

The VM clones the branch given with `--repo`/`--ref` (default: this fork, branch
`feat/mistral-replace-gladys-plus`): push it before creating a VM.

## Proxmox VE

In the Proxmox host shell (Datacenter > node > Shell):

```bash
curl -fsSLO https://raw.githubusercontent.com/BeatSkip/Le-Gladys/feat/mistral-replace-gladys-plus/deploy/vm/create-vm-proxmox.sh
bash create-vm-proxmox.sh --ssh-key /root/.ssh/authorized_keys --bridge vmbr0
```

- Without `--ssh-key`, give `--password` to log in on the console as `gladys`.
- The disk defaults to `local-lvm` (`--storage`); the cloud-init snippet is written
  to the `local` storage, which gets the "snippets" content type if it lacks it.
- Pass a Zigbee/Z-Wave/Bluetooth USB dongle through with `--usb 10c4:ea60`
  (vendor:product id from `lsusb` on the host); repeat for several devices.
- Keep the VM on the LAN bridge (not NAT) so Gladys discovers your devices.
- First boot takes 10-20 minutes (Docker install + image build). Follow it with
  `qm terminal <vmid>` then `tail -f /var/log/gladys-install.log`. The IP shows
  in the VM summary once the guest agent runs: open `http://<ip>`.

## Any existing VM

```bash
sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/BeatSkip/Le-Gladys/feat/mistral-replace-gladys-plus/deploy/vm/install.sh)"
```

Options: `--tz Europe/Paris`, `--port 80`, `--repo URL`, `--ref BRANCH`.

## Other hypervisors (seed ISO)

```bash
./make-seed-iso.sh --ssh-key ~/.ssh/id_ed25519.pub --tz Europe/Paris
```

Create a VM from the Ubuntu 24.04 cloud image
(`noble-server-cloudimg-amd64.img`, grown to 32 GB), attach `gladys-seed.iso` as a
CD-ROM and boot: cloud-init installs Gladys.

## Sizing

2 vCPU and 4 GB RAM (the image build needs it; Gladys itself runs in 1 GB),
32 GB disk.

## Updating

`sudo gladys-update` in the VM pulls the branch and rebuilds the image. The
in-app upgrade button pulls the upstream `gladysassistant/gladys` image: do
not use it on this build.

## After the install

1. Create the admin account at `http://<ip>`.
2. Add your Mistral API key in Integrations > Mistral AI (chat, voice, TTS/STT).
3. Optional: set a public URL (Cloudflare Tunnel, Tailscale Funnel...) for remote
   access, webhooks and OwnTracks.
