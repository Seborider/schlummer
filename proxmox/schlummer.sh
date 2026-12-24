#!/usr/bin/env bash
# Schlummer – Proxmox VE installer (run on the PVE host as root):
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/Seborider/schlummer/main/proxmox/schlummer.sh)"
# Creates a Debian 12 LXC, installs Schlummer + Tailscale inside, prints the https://*.ts.net address.
# Update later from the host:  pct exec <CTID> -- /usr/local/bin/schlummer update
set -euo pipefail

REPO="${SCHLUMMER_REPO:-Seborider/schlummer}"
BRANCH="${SCHLUMMER_BRANCH:-main}"
APP="Schlummer"

c_ok=$'\e[32m✔\e[0m' c_info=$'\e[36m•\e[0m' c_err=$'\e[31m✘\e[0m'
msg() { echo -e " ${c_info} $*"; }
ok() { echo -e " ${c_ok} $*"; }
die() { echo -e " ${c_err} $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Bitte als root auf dem Proxmox-Host ausführen"
command -v pveversion >/dev/null || die "Kein Proxmox VE gefunden"
command -v whiptail >/dev/null || die "whiptail fehlt"

# --- defaults ---
CTID=$(pvesh get /cluster/nextid)
HOSTNAME=schlummer
CORES=1
RAM=1024
DISK=4
BRIDGE=vmbr0
# Active storage with the most free space (pvesm columns: Name Type Status Total Used Available %; KiB).
best_storage() { pvesm status -content "$1" 2>/dev/null | awk 'NR>1 && $3=="active" {print $6, $1}' | sort -n | tail -1 | cut -d' ' -f2; }
free_kib() { pvesm status 2>/dev/null | awk -v s="$1" '$1==s {print $6}'; }
STORAGE=$(best_storage rootdir)
TMPL_STORAGE=$(best_storage vztmpl)
TS_AUTHKEY=""

whiptail --title "$APP" --yesno "Neuen LXC-Container für $APP anlegen?\n\nStandard: CT $CTID, ${CORES} Kern, ${RAM} MB RAM, ${DISK} GB auf '$STORAGE' ($(( $(free_kib "$STORAGE") / 1024 / 1024 )) GB frei), Netz $BRIDGE (DHCP)." 13 70 || exit 0
if ! whiptail --title "$APP" --yesno "Standard-Einstellungen verwenden?" --yes-button "Standard" --no-button "Anpassen" 8 50; then
  CTID=$(whiptail --inputbox "Container-ID" 8 50 "$CTID" 3>&1 1>&2 2>&3)
  HOSTNAME=$(whiptail --inputbox "Hostname" 8 50 "$HOSTNAME" 3>&1 1>&2 2>&3)
  CORES=$(whiptail --inputbox "CPU-Kerne" 8 50 "$CORES" 3>&1 1>&2 2>&3)
  RAM=$(whiptail --inputbox "RAM (MB)" 8 50 "$RAM" 3>&1 1>&2 2>&3)
  DISK=$(whiptail --inputbox "Disk (GB)" 8 50 "$DISK" 3>&1 1>&2 2>&3)
  STORAGE=$(whiptail --inputbox "Storage für das Root-Dateisystem" 8 50 "$STORAGE" 3>&1 1>&2 2>&3)
  BRIDGE=$(whiptail --inputbox "Netzwerk-Bridge" 8 50 "$BRIDGE" 3>&1 1>&2 2>&3)
fi
TS_AUTHKEY=$(whiptail --passwordbox "Tailscale Auth-Key (optional).\nLeer lassen, um dich stattdessen per Link anzumelden." 10 60 3>&1 1>&2 2>&3) || true
[ -n "$STORAGE" ] && [ -n "$TMPL_STORAGE" ] || die "Kein passender Storage gefunden"
# Need the disk plus 1 GB headroom; directory storages hold the disk as a growing file.
need=$(( (DISK + 1) * 1024 * 1024 ))
[ "$(free_kib "$STORAGE")" -ge "$need" ] 2>/dev/null || die "Storage '$STORAGE' hat zu wenig freien Platz für ${DISK} GB"
[ "$(free_kib "$TMPL_STORAGE")" -ge $((1024 * 1024)) ] 2>/dev/null || die "Storage '$TMPL_STORAGE' hat zu wenig Platz für die Vorlage"
pct status "$CTID" >/dev/null 2>&1 && die "CT $CTID existiert bereits"

# --- template ---
msg "Suche Debian-12-Vorlage"
pveam update >/dev/null
TEMPLATE=$(pveam available --section system | awk '/debian-12-standard/ {print $2}' | sort -V | tail -1)
[ -n "$TEMPLATE" ] || die "Keine Debian-12-Vorlage gefunden"
pveam list "$TMPL_STORAGE" | grep -q "$TEMPLATE" || pveam download "$TMPL_STORAGE" "$TEMPLATE" >/dev/null
ok "Vorlage $TEMPLATE"

# --- container ---
msg "Erzeuge CT $CTID"
pct create "$CTID" "${TMPL_STORAGE}:vztmpl/${TEMPLATE}" \
  --hostname "$HOSTNAME" --cores "$CORES" --memory "$RAM" --swap 512 \
  --rootfs "${STORAGE}:${DISK}" --net0 "name=eth0,bridge=${BRIDGE},ip=dhcp" \
  --unprivileged 1 --features nesting=1 --onboot 1 --tags schlummer \
  --description "$APP – Schlaf-Tracker. Update: pct exec $CTID -- /usr/local/bin/schlummer update" >/dev/null
# Tailscale needs /dev/net/tun inside the unprivileged container.
cat >>"/etc/pve/lxc/${CTID}.conf" <<'EOF'
lxc.cgroup2.devices.allow: c 10:200 rwm
lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file
EOF
pct start "$CTID"
for i in $(seq 1 60); do pct exec "$CTID" -- env LANG=C.UTF-8 getent hosts deb.debian.org >/dev/null 2>&1 && break; [ "$i" = 60 ] && die "Container hat kein Netz"; sleep 1; done
ok "CT $CTID läuft"

# --- install inside ---
TMP=$(mktemp)
curl -fsSL "https://raw.githubusercontent.com/${REPO}/${BRANCH}/proxmox/schlummer-ct.sh" -o "$TMP"
pct push "$CTID" "$TMP" /usr/local/bin/schlummer --perms 755
rm -f "$TMP"
pct exec "$CTID" -- env LANG=C.UTF-8 LC_ALL=C.UTF-8 SCHLUMMER_REPO="$REPO" SCHLUMMER_BRANCH="$BRANCH" TS_AUTHKEY="$TS_AUTHKEY" /usr/local/bin/schlummer install

echo
ok "$APP ist installiert."
echo "   Update:   pct exec $CTID -- /usr/local/bin/schlummer update"
echo "   Backup:   läuft jede Nacht um 03:30 nach /var/lib/schlummer/backups (manuell: pct exec $CTID -- /usr/local/bin/schlummer backup)"
echo "   Restore:  pct exec $CTID -- /usr/local/bin/schlummer restore /var/lib/schlummer/backups/schlummer-<datum>.db"
echo "   Tipp:     Nimm den Container in einen Proxmox-Backup-Job (vzdump/PBS) auf, damit es eine Kopie außerhalb gibt."
