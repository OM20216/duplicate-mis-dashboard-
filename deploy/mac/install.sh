#!/bin/bash
# Installs or updates the MIS dashboard on a Mac that stays on 24/7.
# Run as your normal user (not with sudo) from the project folder:
#   bash deploy/mac/install.sh [hostname]
# Safe to run again after every code update.
set -euo pipefail

[ "$(uname)" = Darwin ] || { echo "This script is for macOS."; exit 1; }
[ "$(id -u)" -ne 0 ] || { echo "Run without sudo; it asks for the password when needed."; exit 1; }
command -v brew >/dev/null || { echo "Install Homebrew first: https://brew.sh"; exit 1; }

SRC="$(cd "$(dirname "$0")/../.." && pwd)"
APP=/opt/mis-dashboard          # not under Desktop/Documents: macOS blocks services there
RUN="$APP/run"
ENGINE="$APP/workflow-engine"
SITE_HOST="${1:-$(scutil --get LocalHostName).local}"
SITE_HOST="$(echo "$SITE_HOST" | tr '[:upper:]' '[:lower:]')"

echo "==> Installing PHP, Node.js and Caddy"
brew list php@8.3 >/dev/null 2>&1 || brew install php@8.3
brew list node >/dev/null 2>&1 || brew install node
brew list caddy >/dev/null 2>&1 || brew install caddy
PHP_DIR="$(brew --prefix php@8.3)"
NODE_BIN="$(brew --prefix)/bin/node"
CADDY_BIN="$(brew --prefix)/bin/caddy"

echo "==> Copying the project to $APP"
sudo mkdir -p "$APP"
sudo chown "$(id -un)":staff "$APP"
rsync -a --delete \
  --exclude .git --exclude /run --exclude /workflow-engine/storage \
  --exclude '/workflow-engine/storage_schedule*' --exclude /workflow-engine/config.local.php \
  --exclude /roster/data \
  "$SRC/" "$APP/"
mkdir -p "$RUN" "$ENGINE/storage"
chmod 700 "$ENGINE/storage"
# Rosters are copied once; after that the Mac's own rosters are kept.
[ -d "$APP/roster/data" ] || { [ -d "$SRC/roster/data" ] && cp -R "$SRC/roster/data" "$APP/roster/data"; } || mkdir -p "$APP/roster/data"
chmod 700 "$APP/roster/data"

if [ ! -f "$ENGINE/config.local.php" ]; then
  if [ -f "$SRC/workflow-engine/config.local.php" ]; then
    cp "$SRC/workflow-engine/config.local.php" "$ENGINE/config.local.php"
  else
    echo "Missing database settings. Copy workflow-engine/config.local.php from the old PC to:"
    echo "  $ENGINE/config.local.php"
    echo "then run this script again."
    exit 1
  fi
fi
chmod 600 "$ENGINE/config.local.php"
[ -s "$ENGINE/storage/scheduler_token" ] || (umask 077; openssl rand -hex 32 > "$ENGINE/storage/scheduler_token")

echo "==> Checking the database connection"
"$PHP_DIR/bin/php" -r 'require $argv[1]."/src/DB.php"; WF\DB::query("SELECT 1"); echo "    OK\n";' "$ENGINE" \
  || { echo "This Mac cannot reach the database. The database server must allow its IP address."; exit 1; }

echo "==> Writing service settings"
fill() {
  sed -e "s|@APP@|$APP|g" -e "s|@RUN@|$RUN|g" -e "s|@HOST@|$SITE_HOST|g" -e "s|@USER@|$(id -un)|g" \
      -e "s|@PHP_DIR@|$PHP_DIR|g" -e "s|@NODE_BIN@|$NODE_BIN|g" -e "s|@CADDY_BIN@|$CADDY_BIN|g" "$1"
}
fill "$APP/deploy/mac/Caddyfile" > "$RUN/Caddyfile"
fill "$APP/deploy/mac/php-fpm.conf" > "$RUN/php-fpm.conf"
"$PHP_DIR/sbin/php-fpm" -t --fpm-config "$RUN/php-fpm.conf"
"$CADDY_BIN" validate --config "$RUN/Caddyfile" --adapter caddyfile >/dev/null

for name in php roster web scheduler; do
  label="in.openmind.mis.$name"
  plist="/Library/LaunchDaemons/$label.plist"
  fill "$APP/deploy/mac/$label.plist" | sudo tee "$plist" >/dev/null
  sudo chown root:wheel "$plist"
  sudo chmod 644 "$plist"
  sudo launchctl bootout "system/$label" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sudo launchctl print "system/$label" >/dev/null 2>&1 || break
    sleep 1
  done
  sudo launchctl bootstrap system "$plist"
done

echo "==> Keeping this Mac awake and restarting after a power cut"
sudo pmset -a sleep 0 disksleep 0
sudo pmset -a autorestart 1 2>/dev/null || true
sudo /usr/libexec/ApplicationFirewall/socketfilterfw --add "$(readlink -f "$CADDY_BIN")" >/dev/null || true
sudo /usr/libexec/ApplicationFirewall/socketfilterfw --unblockapp "$(readlink -f "$CADDY_BIN")" >/dev/null || true

echo "==> Checking the dashboard"
ok=""
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8081/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || { echo "The dashboard did not start. See the logs in $RUN"; exit 1; }

CERT="$RUN/caddy/caddy/pki/authorities/local/root.crt"
for _ in $(seq 1 15); do [ -f "$CERT" ] && break; sleep 1; done
if [ -f "$CERT" ]; then
  cp "$CERT" "$RUN/mis-dashboard-certificate.crt"
  sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "$CERT" || true
fi

cat <<DONE

Done. The dashboard is running at:  https://$SITE_HOST/
Next steps (details in deploy/mac/README.md):
  1. Add the sign-in addresses for https://$SITE_HOST in Azure.
  2. Install $RUN/mis-dashboard-certificate.crt on each office PC.
  3. Turn off "MIS Workflow Scheduler" on the old Windows PC.
DONE
