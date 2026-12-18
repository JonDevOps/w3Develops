#!/usr/bin/env bash
# Starts the production build on 127.0.0.1:3299 and runs the passive ZAP plan
# against it. Run inside the Firebase emulators (see .github/workflows/zap.yml),
# so any server-side Firestore/Auth reads go to the local emulators.
set -euo pipefail
: "${ZAP_RUNNER:?}" "${ZAP_PLAN:?}"
PORT=3299
LOG="${RUNNER_TEMP:-/tmp}/next.log"
NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT" >"$LOG" 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null || true' EXIT
for _ in $(seq 1 90); do curl -sf -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
curl -sf -o /dev/null "http://127.0.0.1:$PORT/" || { echo "Server did not start"; cat "$LOG"; exit 1; }
# ZAP's own proxy defaults to 8080, which the Firestore emulator uses.
bash "$ZAP_RUNNER" -cmd -port 8095 -autorun "$ZAP_PLAN"
