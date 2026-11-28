#!/usr/bin/env bash
# TABAH! — GitHub Device-Flow authentication bootstrap.
#
# SECURITY CONTRACT:
#   - Uses GitHub's official OAuth Device Flow with the GitHub CLI public client_id.
#   - The access token NEVER appears in this conversation, in logs, in project
#     files, or on disk: it is parsed into a shell variable and piped straight
#     into `gh auth login --with-token`, which stores it in GitHub CLI's own
#     credential store (~/.config/gh/hosts.yml, mode 600) — the mechanism the
#     project owner explicitly approved.
#   - This script contains no secrets; the status file it writes contains only
#     the user_code (safe to display) and step markers.
set -u

GH_BIN="/home/z/my-project/tools/bin/gh"
STATUS="/home/z/my-project/scripts/.gh-auth-status"
CLIENT_ID="178c6fc778ccc68e1d6a"   # GitHub CLI's public OAuth client_id
SCOPE="repo,read:org,workflow"      # repo = push/release, read:org = gh validation, workflow = pushing .github/workflows

rm -f "$STATUS"

# 1. Request a device + user code
RESP=$(curl -sS -X POST \
  -H "Accept: application/json" \
  -d "client_id=${CLIENT_ID}&scope=${SCOPE}" \
  https://github.com/login/device/code) || { echo "FAILED: device code request error" > "$STATUS"; exit 1; }

DEVICE_CODE=$(printf '%s' "$RESP" | sed -n 's/.*"device_code":"\([^"]*\)".*/\1/p')
USER_CODE=$(printf '%s' "$RESP" | sed -n 's/.*"user_code":"\([^"]*\)".*/\1/p')
VERIFY_URI=$(printf '%s' "$RESP" | sed -n 's/.*"verification_uri":"\([^"]*\)".*/\1/p')
INTERVAL=$(printf '%s' "$RESP" | sed -n 's/.*"interval":\([0-9]*\).*/\1/p')
EXPIRES_IN=$(printf '%s' "$RESP" | sed -n 's/.*"expires_in":\([0-9]*\).*/\1/p')

if [ -z "${DEVICE_CODE}" ] || [ -z "${USER_CODE}" ]; then
  echo "FAILED: could not parse device code response" > "$STATUS"
  exit 1
fi
INTERVAL=${INTERVAL:-5}
EXPIRES_IN=${EXPIRES_IN:-900}

echo "CODE:${USER_CODE}" > "$STATUS"
echo "URI:${VERIFY_URI}" >> "$STATUS"
echo "WAITING" >> "$STATUS"

# 2. Poll GitHub until the user authorizes (token kept in memory only)
ELAPSED=0
while [ "$ELAPSED" -lt "$EXPIRES_IN" ]; do
  sleep "$INTERVAL"
  ELAPSED=$((ELAPSED + INTERVAL))
  TOKEN_RESP=$(curl -sS -X POST \
    -H "Accept: application/json" \
    -d "client_id=${CLIENT_ID}" \
    -d "device_code=${DEVICE_CODE}" \
    -d "grant_type=urn:ietf:params:oauth:grant-type:device_code" \
    https://github.com/login/oauth/access_token)

  if printf '%s' "$TOKEN_RESP" | grep -q '"access_token"'; then
    TOKEN=$(printf '%s' "$TOKEN_RESP" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
    # Hand the token straight to GitHub CLI's credential store via stdin.
    GH_ERR=$(printf '%s' "$TOKEN" | "$GH_BIN" auth login --with-token --hostname github.com 2>&1 >/dev/null)
    if [ $? -eq 0 ]; then
      "$GH_BIN" auth setup-git >/dev/null 2>&1
      echo "AUTHORIZED" > "$STATUS"
    else
      # gh's stderr never contains the token itself — safe to log for diagnosis.
      echo "FAILED: gh rejected token: ${GH_ERR}" > "$STATUS"
    fi
    unset TOKEN
    exit 0
  elif printf '%s' "$TOKEN_RESP" | grep -q 'authorization_pending'; then
    : # keep waiting
  elif printf '%s' "$TOKEN_RESP" | grep -q 'slow_down'; then
    INTERVAL=$((INTERVAL + 5))
  elif printf '%s' "$TOKEN_RESP" | grep -q 'expired_token'; then
    echo "EXPIRED" > "$STATUS"
    exit 1
  elif printf '%s' "$TOKEN_RESP" | grep -q 'unsupported_grant_type\|incorrect_client_id'; then
    echo "FAILED: client/flow rejected by GitHub" > "$STATUS"
    exit 1
  fi
done

echo "EXPIRED" > "$STATUS"
exit 1
