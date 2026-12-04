#!/usr/bin/env bash
set -euo pipefail

API_BASE="${API_BASE:-http://localhost:3005}"
FROM_NUMBER="${1:-+447700900123}"
TO_DDI="${2:-+441473974767}"
AGENT_ID="${3:-finley.collis@vinttro.co.uk}"
AGENT_NAME="${4:-Finley Collis}"

if command -v uuidgen >/dev/null 2>&1; then
  UUID_VAL="$(uuidgen | tr '[:upper:]' '[:lower:]')"
elif [ -r /proc/sys/kernel/random/uuid ]; then
  UUID_VAL="$(cat /proc/sys/kernel/random/uuid)"
else
  UUID_VAL="$(date +%s)-$$-$RANDOM"
fi

CALL_SID="CA_TEST_${UUID_VAL}"
PROBE_SID="CA_PROBE_${UUID_VAL}"
ROOM_ID="Room_${CALL_SID}"

url_encode() {
  python3 -c 'import urllib.parse, sys; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"
}

ENC_ROOM="$(url_encode "${ROOM_ID}")"
ENC_CALL="$(url_encode "${CALL_SID}")"
ENC_NAME="$(url_encode "${AGENT_NAME}")"
ENC_AGENT="$(url_encode "${AGENT_ID}")"

echo "=========================================="
echo " CallSid  : ${CALL_SID}"
echo " ProbeSid : ${PROBE_SID}"
echo " RoomId   : ${ROOM_ID}"
echo " From     : ${FROM_NUMBER}"
echo " To (DDI) : ${TO_DDI}"
echo " Agent    : ${AGENT_NAME} (${AGENT_ID})"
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
read -r -p "Press [Enter] to simulate mobile agent answering probe and pressing 1..."

echo ""
echo "2) Sending /api/communicator/accept-probe (Digits=1)..."
curl -sS -X POST "${API_BASE}/api/communicator/accept-probe?roomId=${ENC_ROOM}&callId=${ENC_CALL}&agentName=${ENC_NAME}&agentId=${ENC_AGENT}" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "Digits=1&CallSid=${PROBE_SID}&From=${TO_DDI}&To=${FROM_NUMBER}"
echo ""

echo ""
echo "3) Checking call state in Redis (via /api/communicator/calls/active or status)..."
curl -sS "${API_BASE}/api/agents/${ENC_AGENT}/status"
echo ""

echo ""
read -r -p "Press [Enter] to simulate mobile call hangup (status-callback: completed)..."
curl -sS -X POST "${API_BASE}/api/communicator/status-callback" \
  -H "Content-Type: application/json" \
  -d "{
    \"CallSid\": \"${CALL_SID}\",
    \"CallStatus\": \"completed\",
    \"CallDuration\": \"48\",
    \"From\": \"${FROM_NUMBER}\"
  }"
echo ""