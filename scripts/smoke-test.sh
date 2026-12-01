#!/usr/bin/env bash
# Smoke tests for the whoami stack.
# Usage: ./scripts/smoke-test.sh [BASE_URL]
# Non-stack checks (mailpit etc.) degrade to warnings when services are absent.
set -uo pipefail
BASE="${1:-http://127.0.0.1:3000}"
FAILED=0
fail() { echo "FAIL: $1"; FAILED=1; }

echo "→ app health"
health=$(curl -fsS -m 10 "$BASE/api/health" || true)
if echo "$health" | grep -qE '"status"\s*:\s*"(ok|healthy)"'; then
  echo "  ok"
else
  fail "health endpoint did not return ok/healthy (got: ${health:0:80})"
fi

echo "→ baseline security headers (app-level, via next.config headers)"
hdrs=$(curl -sSI -m 10 "$BASE" || true)
require_hdr() { echo "$hdrs" | grep -qiE "$1" || fail "$2"; }
require_hdr 'x-frame-options:[[:space:]]*deny' "X-Frame-Options: DENY missing"
require_hdr 'content-security-policy:.*frame-ancestors' "Content-Security-Policy frame-ancestors missing"
require_hdr 'strict-transport-security:' "Strict-Transport-Security missing"
require_hdr 'x-content-type-options:[[:space:]]*nosniff' "X-Content-Type-Options: nosniff missing"
if echo "$hdrs" | grep -qiE '^x-powered-by:'; then
  fail "X-Powered-By header still present (poweredByHeader not disabled?)"
fi

echo "→ /admin must not be reachable anonymously"
admin_code=$(curl -s -o /dev/null -w '%{http_code}' -m 10 "$BASE/admin/users" || true)
if [[ "$admin_code" == "200" ]]; then
  fail "/admin/users returned 200 without a session (ADMIN_BYPASS on? anonymous superadmin)"
else
  echo "  ok (HTTP $admin_code)"
fi

echo "→ rate limiting"
echo "  skip (limiter lives in app code + valkey; verified at bootstrap with a live redis)"

echo "→ Mailpit captured a test email (dev only)"
if [[ "${EMAIL_PROVIDER:-}" == "mailpit" ]]; then
  MP_URL="${MAILPIT_URL:-http://127.0.0.1:8025}"
  send=$(curl -s -X POST "$MP_URL/api/v1/send" -H 'Content-Type: application/json' \
    -d '{"From":{"Email":"smoke@whoami.local"},"To":[{"Email":"smoke@whoami.local"}],"Subject":"smoke-test","HTML":"<b>hi</b>","Text":"hi"}' || true)
  if echo "$send" | grep -q '"ID"'; then
    echo "  ok"
  else
    echo "  WARN: Mailpit not reachable at $MP_URL (dev-only service)"
  fi
else
  echo "  skip (EMAIL_PROVIDER=${EMAIL_PROVIDER:-unset})"
fi

if [[ "$FAILED" == "1" ]]; then
  echo "SMOKE TESTS FAILED"
  exit 1
fi
echo "ALL SMOKE TESTS PASSED"
