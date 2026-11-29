#!/usr/bin/env bash
# TABAH! — claims a pending device-flow grant.
# Reads the saved device_code (scripts/.gh-device-code) and polls GitHub until
# the user authorizes it. The access token is piped straight into gh's
# credential store and never touches disk or the conversation.
set -u
GH_BIN="/home/z/my-project/tools/bin/gh"
CLIENT_ID="178c6fc778ccc68e1d6a"
DEVICE_CODE_FILE="/home/z/my-project/scripts/.gh-device-code"
STATUS="/home/z/my-project/scripts/.gh-auth-status"
INTERVAL=5

[ -f "$DEVICE_CODE_FILE" ] || { echo "FAILED: no device code saved" > "$STATUS"; exit 1; }
DEVICE_CODE=$(cat "$DEVICE_CODE_FILE")

for i in $(seq 1 110); do   # ~9+ minutes of polling
  sleep "$INTERVAL"
  RESP=$(curl -sS -X POST -H "Accept: application/json" \
    -d "client_id=${CLIENT_ID}" -d "device_code=${DEVICE_CODE}" \
    -d "grant_type=urn:ietf:params:oauth:grant-type:device_code" \
    https://github.com/login/oauth/access_token)
  if printf '%s' "$RESP" | grep -q '"access_token"'; then
    TOKEN=$(printf '%s' "$RESP" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
    printf '%s' "$TOKEN" | "$GH_BIN" auth login --with-token --hostname github.com >/dev/null 2>&1 \
      && "$GH_BIN" auth setup-git >/dev/null 2>&1 \
      && echo "AUTHORIZED" > "$STATUS" || echo "FAILED: gh rejected token" > "$STATUS"
    unset TOKEN
    exit 0
  elif printf '%s' "$RESP" | grep -q 'authorization_pending'; then
    :
  elif printf '%s' "$RESP" | grep -q 'slow_down'; then
    INTERVAL=$((INTERVAL + 5))
  elif printf '%s' "$RESP" | grep -q 'expired_token\|bad_verification_code'; then
    echo "EXPIRED" > "$STATUS"; exit 1
  fi
done
echo "TIMEOUT" > "$STATUS"
