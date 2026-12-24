#!/usr/bin/env bash
# Schlummer – runs INSIDE the LXC container. Installed as /usr/local/bin/schlummer.
#   schlummer install   first install (called by the Proxmox host script)
#   schlummer update    backup, build the latest main branch, restart, roll back if the health check fails
#   schlummer backup    SQLite snapshot + CSV export to /var/lib/schlummer/backups (keeps 14)
#   schlummer restore <file.db>
set -euo pipefail
# pct exec passes the host's environment through: use our own PATH and a locale Debian always has.
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export LANG=C.UTF-8 LC_ALL=C.UTF-8
unset LANGUAGE

REPO="${SCHLUMMER_REPO:-Seborider/schlummer}"
BRANCH="${SCHLUMMER_BRANCH:-main}"
APP=/opt/schlummer
DATA=/var/lib/schlummer
BACKUPS=$DATA/backups
KEEP=14

c_ok=$'\e[32m✔\e[0m' c_info=$'\e[36m•\e[0m' c_err=$'\e[31m✘\e[0m'
msg() { echo -e " ${c_info} $*"; }
ok() { echo -e " ${c_ok} $*"; }
die() { echo -e " ${c_err} $*" >&2; exit 1; }

install_node() {
  local arch; case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) die "Unbekannte Architektur $(uname -m)" ;; esac
  local file
  file=$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep -oE "node-v[0-9.]+-linux-${arch}\.tar\.xz" | head -1)
  [ -n "$file" ] || die "Node.js 24 nicht gefunden"
  msg "Installiere ${file%.tar.xz}"
  curl -fsSL "https://nodejs.org/dist/latest-v24.x/${file}" | tar -xJ -C /usr/local --strip-components=1
  hash -r
  /usr/local/bin/node -v >/dev/null 2>&1 || die "Node.js wurde nicht korrekt installiert (/usr/local/bin/node fehlt)"
  ok "Node $(/usr/local/bin/node -v)"
}

# Download the source of $BRANCH into $1 and build it there.
fetch_release() {
  local dest=$1
  rm -rf "$dest" && mkdir -p "$dest"
  if [ -n "${SCHLUMMER_TARBALL:-}" ]; then tar -xzf "$SCHLUMMER_TARBALL" -C "$dest" --strip-components=1 # local testing
  else curl -fsSL "https://codeload.github.com/${REPO}/tar.gz/refs/heads/${BRANCH}" | tar -xz -C "$dest" --strip-components=1; fi
  (cd "$dest" && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent >/dev/null && npm prune --omit=dev --no-audit --no-fund --loglevel=error)
  install -m 755 "$dest/proxmox/schlummer-ct.sh" /usr/local/bin/schlummer.new # picked up after a successful start
}

health() {
  for _ in $(seq 1 30); do
    curl -fsS http://127.0.0.1:3000/api/health 2>/dev/null && return 0
    sleep 1
  done
  return 1
}

backup() {
  mkdir -p "$BACKUPS"
  local ts; ts=$(date +%F-%H%M%S)
  if [ -f "$DATA/schlummer.db" ]; then
    sqlite3 "$DATA/schlummer.db" ".backup '$BACKUPS/schlummer-$ts.db'"
    (cd "$APP" && DATA_DIR=$DATA node scripts/export.ts "$BACKUPS/logs-$ts") || msg "CSV-Export übersprungen"
    ok "Backup: $BACKUPS/schlummer-$ts.db"
  fi
  # keep the newest $KEEP of each kind
  ls -1t "$BACKUPS"/schlummer-*.db 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
  ls -1td "$BACKUPS"/logs-* 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -rf
  chown -R schlummer:schlummer "$BACKUPS"
}

write_units() {
  cat >/etc/systemd/system/schlummer.service <<EOF
[Unit]
Description=Schlummer
After=network-online.target
Wants=network-online.target

[Service]
User=schlummer
WorkingDirectory=$APP
Environment=NODE_ENV=production PORT=3000 HOST=127.0.0.1 DATA_DIR=$DATA
ExecStart=/usr/local/bin/node server.ts
Restart=always
RestartSec=3
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF
  cat >/etc/systemd/system/schlummer-backup.service <<'EOF'
[Unit]
Description=Schlummer backup

[Service]
Type=oneshot
ExecStart=/usr/local/bin/schlummer backup
EOF
  cat >/etc/systemd/system/schlummer-backup.timer <<'EOF'
[Unit]
Description=Nightly Schlummer backup

[Timer]
OnCalendar=*-*-* 03:30
Persistent=true

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
}

do_install() {
  msg "Pakete installieren"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates sqlite3 xz-utils jq >/dev/null
  ln -sf /usr/share/zoneinfo/Europe/Berlin /etc/localtime
  install_node
  id schlummer >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin schlummer
  mkdir -p "$DATA" "$BACKUPS" && chown -R schlummer:schlummer "$DATA" && chmod 750 "$DATA"
  msg "Lade Schlummer"
  fetch_release "$APP"
  write_units
  systemctl enable --now schlummer.service schlummer-backup.timer >/dev/null 2>&1
  health >/dev/null || die "Schlummer startet nicht: journalctl -u schlummer"
  mv -f /usr/local/bin/schlummer.new /usr/local/bin/schlummer
  ok "Schlummer läuft ($(curl -fsS http://127.0.0.1:3000/api/health | jq -r .version))"

  msg "Installiere Tailscale"
  curl -fsSL https://tailscale.com/install.sh | sh >/dev/null
  if [ -n "${TS_AUTHKEY:-}" ]; then tailscale up --authkey="$TS_AUTHKEY" --hostname=schlummer
  else echo; msg "Öffne den folgenden Link, um den Container in dein Tailnet aufzunehmen:"; tailscale up --hostname=schlummer; fi
  tailscale serve --bg 3000 >/dev/null || die "tailscale serve fehlgeschlagen. Ist HTTPS im Tailnet aktiviert? (admin console → DNS → HTTPS Certificates)"
  local name; name=$(tailscale status --json | jq -r '.Self.DNSName' | sed 's/\.$//')
  ok "Fertig: https://${name}"
}

do_update() {
  [ -d "$APP" ] || die "Keine Installation in $APP"
  local old new
  old=$(curl -fsS http://127.0.0.1:3000/api/health 2>/dev/null | jq -r .version || echo "?")
  backup
  local snapshot; snapshot=$(ls -1t "$BACKUPS"/schlummer-*.db 2>/dev/null | head -1 || true)
  msg "Lade und baue $BRANCH"
  fetch_release "$APP.new"
  systemctl stop schlummer
  rm -rf "$APP.prev" && mv "$APP" "$APP.prev" && mv "$APP.new" "$APP"
  systemctl start schlummer
  if new=$(health); then
    mv -f /usr/local/bin/schlummer.new /usr/local/bin/schlummer
    ok "Aktualisiert: $old → $(echo "$new" | jq -r .version)"
  else
    echo -e " ${c_err} Neue Version startet nicht, stelle $old wieder her" >&2
    rm -f /usr/local/bin/schlummer.new
    systemctl stop schlummer
    rm -rf "$APP" && mv "$APP.prev" "$APP"
    [ -n "$snapshot" ] && install -o schlummer -g schlummer -m 640 "$snapshot" "$DATA/schlummer.db" && rm -f "$DATA/schlummer.db-wal" "$DATA/schlummer.db-shm"
    systemctl start schlummer
    health >/dev/null && die "Zurückgerollt auf $old. Logs: journalctl -u schlummer" || die "Rollback fehlgeschlagen. Logs: journalctl -u schlummer"
  fi
}

do_restore() {
  local file=${1:-}
  [ -f "$file" ] || die "Aufruf: schlummer restore $BACKUPS/schlummer-<datum>.db"
  sqlite3 "$file" 'PRAGMA integrity_check' | grep -qx ok || die "$file ist beschädigt"
  backup # current state first, in case the restore was a mistake
  systemctl stop schlummer
  install -o schlummer -g schlummer -m 640 "$file" "$DATA/schlummer.db"
  rm -f "$DATA/schlummer.db-wal" "$DATA/schlummer.db-shm"
  systemctl start schlummer
  health >/dev/null && ok "Wiederhergestellt aus $file" || die "Start nach Restore fehlgeschlagen"
}

[ "$(id -u)" -eq 0 ] || die "Bitte als root ausführen"
case "${1:-}" in
  install) do_install ;;
  update) do_update ;;
  backup) backup ;;
  restore) do_restore "${2:-}" ;;
  *) echo "Aufruf: schlummer install|update|backup|restore <datei>"; exit 1 ;;
esac
