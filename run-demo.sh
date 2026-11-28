#!/usr/bin/env bash
# Startet alle Instanzen aus ./instances lokal (ohne Container), ab Port 8081.
set -euo pipefail
cd "$(dirname "$0")"

port=${BASE_PORT:-8081}
pids=()
trap 'kill "${pids[@]}" 2>/dev/null' EXIT INT TERM

for dir in instances/*/; do
  name=$(basename "$dir")
  (
    set -a
    [ -f "$dir/kalender.env" ] && . "$dir/kalender.env"
    set +a
    export KALENDER_INSTANCE="$name" KALENDER_DATA="$dir" KALENDER_PORT="$port" KALENDER_HOST=127.0.0.1
    exec python3 app/server.py
  ) &
  pids+=($!)
  echo "  $name → http://127.0.0.1:$port/"
  port=$((port + 1))
done

wait
