#!/usr/bin/env bash
set -euo pipefail

# Automatically detects the server's current public uplink IP and updates
# CrowdSec's whitelist so dynamic ISP IP changes never trigger self-bans.

PUB_IP=$(curl -sf --max-time 5 https://api.ipify.org || curl -sf --max-time 5 https://ifconfig.me/ip || true)
PUB_IP=$(echo "$PUB_IP" | tr -d '[:space:]')

if [[ ! "$PUB_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  exit 0
fi

STATE_FILE="/var/run/crowdsec-uplink-ip"
PREV_IP=""
if [[ -f "$STATE_FILE" ]]; then
  PREV_IP=$(cat "$STATE_FILE" | tr -d '[:space:]')
fi

if [[ "$PUB_IP" == "$PREV_IP" ]]; then
  exit 0
fi

kubectl exec -n crowdsec ds/crowdsec-agent -c crowdsec-agent -- sh -c "cat <<EOF > /etc/crowdsec/parsers/s02-enrich/masdika-whitelist.yaml
name: masdika/uplink-whitelist
description: \"Whitelist Masdika server uplink IP\"
whitelist:
  reason: \"Masdika server uplink IP (auto-synced)\"
  ip:
    - \"$PUB_IP\"
EOF"

kubectl exec -n crowdsec deploy/crowdsec-lapi -- cscli decisions delete --ip "$PUB_IP" >/dev/null 2>&1 || true
kubectl rollout restart ds/crowdsec-agent -n crowdsec >/dev/null
echo "$PUB_IP" > "$STATE_FILE"
echo "[crowdsec-uplink-sync] Updated whitelist to $PUB_IP"
