#!/bin/zsh
# Run Homebase in the background (starts at login, restarts if it stops) and share it on your tailnet.
# It runs inside a tmux session on its own tmux server (socket "homebase") because tmux already has Full Disk Access
# for the iMessage bridge; a bare launchd job would block on macOS's Documents-folder privacy prompt.
# launchd keeps a small supervisor alive (kept outside ~/Documents for the same reason) that recreates the tmux
# session if it ever disappears, e.g. after a reboot or `tmux kill-server`.
#   scripts/service.sh install     install + start the launchd agent and turn on Tailscale Serve
#   scripts/service.sh uninstall   stop it and turn off Tailscale Serve for its port
#   scripts/service.sh restart     restart after code changes
#   scripts/service.sh status      show whether it's running and the URL
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
LABEL=com.homebase.server
LEGACY_LABEL=com.claudeweb.server   # pre-rename install (Claude Web), cleaned up by install/uninstall
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
PORT=$(grep -E '^PORT=' "$APP_DIR/.env.local" 2>/dev/null | cut -d= -f2 || true); PORT=${PORT:-4180}
HTTPS_PORT=${HTTPS_PORT:-8443}
NODE=$(command -v node)
TMUX_BIN=$(command -v tmux)
SUP_DIR="$HOME/Library/Application Support/homebase"
LEGACY_SUP_DIR="$HOME/Library/Application Support/claude-web"
SUP="$SUP_DIR/supervise.sh"
TS=$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)

case "${1:-status}" in
  install)
    mkdir -p "$APP_DIR/data" "$SUP_DIR"
    cat > "$SUP" <<EOF
#!/bin/zsh
while true; do
  "$TMUX_BIN" -L homebase has-session -t homebase 2>/dev/null || "$TMUX_BIN" -L homebase new-session -d -s homebase "$APP_DIR/scripts/run-loop.sh"
  sleep 15
done
EOF
    chmod +x "$SUP"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/zsh</string><string>$SUP</string></array>
  <key>WorkingDirectory</key><string>$SUP_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/homebase-launchd.log</string>
  <key>StandardErrorPath</key><string>/tmp/homebase-launchd.log</string>
  <key>ProcessType</key><string>Interactive</string>
</dict>
</plist>
EOF
    # remove the pre-rename (Claude Web) install if it is still around
    launchctl bootout "gui/$(id -u)/$LEGACY_LABEL" 2>/dev/null || true
    rm -f "$HOME/Library/LaunchAgents/$LEGACY_LABEL.plist"
    "$TMUX_BIN" -L claude-web kill-server 2>/dev/null || true
    rm -rf "$LEGACY_SUP_DIR"
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    "$TMUX_BIN" -L homebase kill-session -t homebase 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$PLIST"
    sleep 2
    "$TS" serve --bg --https="$HTTPS_PORT" "http://127.0.0.1:$PORT"
    "$0" status
    ;;
  uninstall)
    "$TS" serve --https="$HTTPS_PORT" off 2>/dev/null || true
    # remove the pre-rename (Claude Web) install if it is still around
    launchctl bootout "gui/$(id -u)/$LEGACY_LABEL" 2>/dev/null || true
    rm -f "$HOME/Library/LaunchAgents/$LEGACY_LABEL.plist"
    "$TMUX_BIN" -L claude-web kill-server 2>/dev/null || true
    rm -rf "$LEGACY_SUP_DIR"
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    "$TMUX_BIN" -L homebase kill-session -t homebase 2>/dev/null || true
    rm -f "$PLIST" "$SUP"
    echo "Removed."
    ;;
  restart)
    pkill -f "$APP_DIR/server/start.mjs" || true   # run-loop.sh starts it again in a few seconds
    echo "Restarting…"
    ;;
  status)
    if curl -fsS "http://127.0.0.1:$PORT/api/meta" >/dev/null 2>&1; then echo "Server:  running on 127.0.0.1:$PORT"; else echo "Server:  not running"; fi
    DNS=$("$TS" status --json 2>/dev/null | grep -m1 '"DNSName"' | sed -E 's/.*"DNSName": *"([^"]*)\.?".*/\1/' | sed 's/\.$//')
    [ -n "$DNS" ] && echo "Open:    https://$DNS:$HTTPS_PORT  (tailnet only)"
    if [ -f "$APP_DIR/data/lan.json" ] && grep -q '"enabled": true' "$APP_DIR/data/lan.json"; then
      LANPORT=$(grep -m1 '"port"' "$APP_DIR/data/lan.json" | grep -o '[0-9]*'); IP=$(ipconfig getifaddr en0 2>/dev/null)
      echo "Wi-Fi:   http://${IP:-THIS-MAC-IP}:$LANPORT  (pair with the code in Settings → Wi-Fi access)"
    else echo "Wi-Fi:   off (turn on in Settings → Wi-Fi access)"; fi
    ;;
  *) echo "usage: $0 install|uninstall|restart|status"; exit 1 ;;
esac
