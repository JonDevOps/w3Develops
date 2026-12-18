#!/usr/bin/env bash
# Dynamic checks against a local production build (issue #568):
# Schemathesis on the site's OpenAPI specs, then a ZAP baseline scan, which
# only spiders and watches responses (no attacks). Needs Docker and a build.
#
# Run with: npm run security:dynamic
# That starts the Auth and Firestore emulators, so the server's database
# calls go to disposable local state. The target is always this machine.
set -uo pipefail

PORT="${DYNAMIC_PORT:-3250}"
TARGET="http://127.0.0.1:$PORT"
REPORTS="${REPORTS_DIR:-reports}"
EXAMPLES="${SCHEMATHESIS_EXAMPLES:-25}"
SPIDER_MINUTES="${ZAP_SPIDER_MINUTES:-1}"
SCHEMATHESIS_IMAGE='schemathesis/schemathesis:v4.35.2@sha256:fc4e3d58b969cb60c3e143c0399a5c51b6827c17c5ed1b39042b233cfb6b6be1'
ZAP_IMAGE='ghcr.io/zaproxy/zaproxy:2.17.1@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c'

# Fail closed: only the emulators and this machine
loopback='^127\.0\.0\.1:[0-9]+$'
if [[ ! "${FIRESTORE_EMULATOR_HOST:-}" =~ $loopback || ! "${FIREBASE_AUTH_EMULATOR_HOST:-}" =~ $loopback ]]; then
  echo "Run this through npm run security:dynamic, which starts the Firebase emulators" >&2
  exit 2
fi
node -e 'import("./tests/security/oracle.mjs").then(m => m.assertLocalTarget(process.argv[1]))' "$TARGET" || exit 2

mkdir -p "$REPORTS"
REPORTS="$(cd "$REPORTS" && pwd)"
# The scanner containers run as their own users
chmod -R a+rwX "$REPORTS"
env -u GOOGLE_APPLICATION_CREDENTIALS \
  FIREBASE_CONFIG='{"projectId":"studio-5652324508-ae238"}' \
  DEVELOPER_API_ENABLED=true DEVELOPER_API_DISCOVERY_ENABLED=true DEVELOPER_API_TEST_ORIGIN="$TARGET" \
  node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT" > "$REPORTS/next.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null' EXIT
for _ in $(seq 1 150); do curl -fs -o /dev/null "$TARGET/robots.txt" && break; sleep 0.2; done
curl -fs -o /dev/null "$TARGET/robots.txt" || { echo "The local server did not start" >&2; exit 1; }

status=0
# The public spec names the live site as its server, so the base URL is
# always overridden. The developer API answers 401 without a token, so the
# check that valid input succeeds is off there; tests/developer-api.test.mjs
# covers signed-in use.
run_schemathesis() {
  local name=$1 spec=$2 base=$3; shift 3
  docker run --rm --network host -v "$REPORTS:/reports" "$SCHEMATHESIS_IMAGE" run "$TARGET$spec" \
    --url "$base" --checks all --max-examples "$EXAMPLES" --seed 568 --request-timeout 15 \
    --report junit --report-dir "/reports/schemathesis-$name" "$@" || status=1
}
run_schemathesis public /openapi.json "$TARGET"
run_schemathesis developer /api/developer/v1/openapi.json "$TARGET/api/developer/v1" --exclude-checks positive_data_acceptance

# ZAP baseline: passive only. .zap/rules.tsv lists triaged alerts.
cp .zap/rules.tsv "$REPORTS/zap-rules.tsv"
chmod a+rw "$REPORTS/zap-rules.tsv"
docker run --rm --network host -v "$REPORTS:/zap/wrk:rw" "$ZAP_IMAGE" \
  zap-baseline.py -t "$TARGET" -m "$SPIDER_MINUTES" -T 10 -I -c zap-rules.tsv -J zap.json -r zap.html -w zap.md
zap_exit=$?
# 0 = clean, 2 = warnings only (-I keeps those from failing); 1 or 3 fail
if [ "$zap_exit" -ne 0 ] && [ "$zap_exit" -ne 2 ]; then status=1; fi
node scripts/security/gate.mjs zap "$REPORTS/zap.json" || status=1

exit "$status"
