#!/usr/bin/env sh
set -eu

mkdir -p "${TS_STATE_DIR:-/var/lib/tailscale}"

if [ -z "${TS_AUTHKEY:-}" ]; then
  echo "TS_AUTHKEY is required"
  exit 1
fi

/usr/sbin/tailscaled \
  --state="${TS_STATE_DIR:-/var/lib/tailscale}/tailscaled.state" \
  --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" \
  --tun=userspace-networking \
  --socks5-server=localhost:1055 \
  --outbound-http-proxy-listen=localhost:1055 &

for i in $(seq 1 30); do
  if tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" status >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" up \
  --auth-key="${TS_AUTHKEY}" \
  ${TS_HOSTNAME:+--hostname="${TS_HOSTNAME}"} \
  --accept-dns=true \
  --reset

adb start-server
exec node /app/server.js