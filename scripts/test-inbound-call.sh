#!/usr/bin/env bash
set -euo pipefail

API_BASE="${API_BASE:-http://localhost:3005}"
FROM_NUMBER="${1:-+447700900123}"
TO_DDI="${2:-+441473974767}"
AGENT_ID="${3:-finley.collis@vinttro.co.uk}"

# Generate a unique test CallSid (GUID / UUID when available, fallback to timestamp+PID)
if command -v uuidgen >/dev/null 2>&1; then
  UUID_VAL="$(uuidgen | tr '[:upper:]' '[:lower:]')"
elif [ -r /proc/sys/kernel/random/uuid ]; then
  UUID_VAL="$(cat /proc/sys/kernel/random/uuid)"
else
  UUID_VAL="$(date +%s)-$$-$RANDOM"
fi

CALL_SID="CA_TEST_${UUID_VAL}"

echo "=========================================="
echo " CallSid : ${CALL_SID}"
echo " From    : ${FROM_NUMBER}"
echo " To (DDI): ${TO_DDI}"
echo " Agent   : ${AGENT_ID}"
echo "=========================================="

echo ""
echo "1) Sending /api/communicator/inbound-call..."
curl -sS -X POST "${API_BASE}/api/communicator/inbound-call" \
  -H "Content-Type: application/json" \
  -d "{
    \"CallSid\": \"${CALL_SID}\",
    \"From\": \"${FROM_NUMBER}\",
    \"To\": \"${TO_DDI}\"
  }"
echo ""

echo ""
echo "Check the browser UI / API logs now."
read -r -p "Press [Enter] to send accept-webrtc and voice-connect..."

echo ""
echo "2) Sending /api/communicator/accept-webrtc..."
curl -sS -X POST "${API_BASE}/api/communicator/accept-webrtc" \
  -H "Content-Type: application/json" \
  -d "{
    \"callId\": \"${CALL_SID}\",
    \"agentId\": \"${AGENT_ID}\"
  }"
echo ""

echo ""
echo "3) Sending /api/communicator/voice-connect..."
curl -sS -X POST "${API_BASE}/api/communicator/voice-connect" \
  -H "Content-Type: application/json" \
  -d "{
    \"CallSid\": \"${CALL_SID}\",
    \"From\": \"client:${AGENT_ID}\",
    \"To\": \"Room_${CALL_SID}\"
  }"
echo ""

echo ""
echo "4) Current agent status in Redis:"
ENCODED_AGENT="$(python3 -c 'import urllib.parse, sys; print(urllib.parse.quote(sys.argv[1], safe=""))' "${AGENT_ID}")"
curl -sS "${API_BASE}/api/agents/${ENCODED_AGENT}/status"
echo ""

echo ""
read -r -p "Press [Enter] to simulate call hangup (status-callback: completed)..."
curl -sS -X POST "${API_BASE}/api/communicator/status-callback" \
  -H "Content-Type: application/json" \
  -d "{
    \"CallSid\": \"${CALL_SID}\",
    \"CallStatus\": \"completed\",
    \"CallDuration\": \"35\",
    \"From\": \"${FROM_NUMBER}\"
  }"
echo ""