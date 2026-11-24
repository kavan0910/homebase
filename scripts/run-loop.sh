#!/bin/zsh
# Keeps the server running inside its tmux session; restarts it a few seconds after it exits.
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.bun/bin:$PATH"
mkdir -p data
while true; do
  node "$PWD/server/start.mjs" >> data/server.log 2>&1
  echo "[$(date)] server exited with $?, restarting" >> data/server.log
  sleep 3
done
