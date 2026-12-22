#!/usr/bin/env bash
# Schemathesis on the site's OpenAPI specs, against a local production build
# (issue #568). Needs Docker and a build. The passive ZAP scan of the same
# build is its own workflow (.github/workflows/zap.yml).
#
# Run with: npm run test:api-schemas
# That starts the Auth and Firestore emulators, so the server's database
# calls go to disposable local state. The target is always this machine.
set -uo pipefail

PORT="${DYNAMIC_PORT:-3250}"
TARGET="http://127.0.0.1:$PORT"
REPORTS="${REPORTS_DIR:-reports}"
EXAMPLES="${SCHEMATHESIS_EXAMPLES:-25}"
SCHEMATHESIS_IMAGE='schemathesis/schemathesis:v4.35.2@sha256:fc4e3d58b969cb60c3e143c0399a5c51b6827c17c5ed1b39042b233cfb6b6be1'

# Fail closed: only the emulators and this machine
loopback='^127\.0\.0\.1:[0-9]+$'
if [[ ! "${FIRESTORE_EMULATOR_HOST:-}" =~ $loopback || ! "${FIREBASE_AUTH_EMULATOR_HOST:-}" =~ $loopback ]]; then
  echo "Run this through npm run test:api-schemas, which starts the Firebase emulators" >&2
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
  docker run --rm --network host -v "$REPORTS:/reports" -v "$PWD/tests/security/schemathesis.toml:/config/schemathesis.toml:ro" \
    "$SCHEMATHESIS_IMAGE" --config-file /config/schemathesis.toml run "$TARGET$spec" \
    --url "$base" --checks all --max-examples "$EXAMPLES" --seed 568 --request-timeout 15 \
    --report junit --report-dir "/reports/schemathesis-$name" "$@" || status=1
}
run_schemathesis public /openapi.json "$TARGET"
run_schemathesis developer /api/developer/v1/openapi.json "$TARGET/api/developer/v1" --exclude-checks positive_data_acceptance

exit "$status"
