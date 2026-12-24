# Schlummer

Self-hosted baby sleep tracker for one household: naps, bedtime, wake-up and night wakings,
a prediction of the next nap and bedtime, push reminders and an iPhone widget.
Data is stored losslessly in the CSV format of the original export (`logs-*.csv`).

## Develop

```bash
npm install
npm run dev          # http://localhost:3000, data in ./data
npm test             # uses the real export in the repo root as fixture (git-ignored)
npm run backtest     # prediction error per nap regime vs. "same as yesterday"
npm run typecheck
```

## Install on Proxmox

On the PVE host as root:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/Seborider/schlummer/main/proxmox/schlummer.sh)"
```

It creates a Debian 12 LXC, installs Node 24, builds Schlummer from the `main` branch (systemd service) and Tailscale, and prints the `https://….ts.net` address.
HTTPS certificates must be enabled in the Tailscale admin console (DNS → HTTPS Certificates).
Then open the address, create the household, then add the second parent under Einstellungen.

| Task | Command (on the PVE host) |
|---|---|
| Update to the latest `main` (backs up first, rolls back if the new version does not start) | `pct exec <CTID> -- /usr/local/bin/schlummer update` |
| Backup now (also runs nightly at 03:30, keeps 14) | `pct exec <CTID> -- /usr/local/bin/schlummer backup` |
| Restore | `pct exec <CTID> -- /usr/local/bin/schlummer restore /var/lib/schlummer/backups/schlummer-<datum>.db` |

Backups are SQLite snapshots plus a CSV export in `/var/lib/schlummer/backups`. Add the container to a vzdump/PBS job for an off-host copy.

## iPhone

- **Web app + reminders:** open the address in Safari → Share → "Zum Home-Bildschirm". Then Einstellungen → Erinnerungen → "Auf diesem Gerät aktivieren" (iOS 16.4+).
- **Widget (iOS 17+):** set `DEVELOPMENT_TEAM` and `BUNDLE_PREFIX` in `ios/Config/Base.xcconfig`, open `ios/Schlummer.xcodeproj`, run on the iPhone.
  In the app, enter the server address and a key from Einstellungen → iPhone-Widget. Add the widget; its button starts and ends a nap.
  With a free Apple ID the app must be re-installed from Xcode every 7 days.
- The phone needs Tailscale connected (enable "VPN On Demand") for the widget and the web app.
