#!/usr/bin/env sh
set -eu

mkdir -p "${TS_STATE_DIR:-/var/lib/tailscale}"

if [ -z "${TS_AUTHKEY:-}" ]; then
  echo "TS_AUTHKEY is required" >&2
  exit 1
fi

# Render has no /dev/net/tun, so run tailscaled in userspace networking mode.
# The SOCKS5 / HTTP proxy on :1055 is for the adbpri app's outbound traffic.
/usr/sbin/tailscaled --state="${TS_STATE_DIR:-/var/lib/tailscale}/tailscaled.state" --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" --tun=userspace-networking --socks5-server=localhost:1055 --outbound-http-proxy-listen=localhost:1055 &
for i in $(seq 1 30); do
  if tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" status >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

# Join the tailnet. TS_HOSTNAME is optional.
if [ -n "${TS_HOSTNAME:-}" ]; then
  tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" up --auth-key="${TS_AUTHKEY}" --hostname="${TS_HOSTNAME}" --accept-dns=true --reset --ssh
else
  tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" up --auth-key="${TS_AUTHKEY}" --accept-dns=true --reset --ssh
fi

echo "Tailscale is up:"
tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" status || true
tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" ip -4 || true

# 9Router dashboard: runs on Render's $PORT, so it answers the service's
# public URL, and it is also reachable over the tailnet at <tailnet-ip>:$PORT.
# The adbpri app moves to its own internal port (default 10000, or 10001 if
# that clashes with $PORT) and stays reachable over the tailnet.
mkdir -p "${DATA_DIR:-/app/data}"
NINEROUTER_PORT="${PORT:-10000}"
ADBPRI_PORT="${ADBPRI_PORT:-10000}"
if [ "$ADBPRI_PORT" = "$NINEROUTER_PORT" ]; then
  ADBPRI_PORT=10001
fi

(cd /app/9router && PORT="$NINEROUTER_PORT" HOSTNAME="${HOSTNAME:-0.0.0.0}" DATA_DIR="${DATA_DIR:-/app/data}" exec node custom-server.js >>/tmp/9router.log 2>&1) &
echo "9Router starting on port $NINEROUTER_PORT (pid $!)"

# Best effort: also serve 9Router on the tailnet MagicDNS name
# (https://<hostname>.<tailnet>.ts.net).
tailscale --socket="${TS_SOCKET:-/tmp/tailscaled.sock}" serve --bg --https=443 "http://127.0.0.1:${NINEROUTER_PORT}" || echo "tailscale serve unavailable (continuing)" >&2

# Start the local adb server.
adb start-server

# Run the adbpri app in the foreground on its internal port.
echo "Starting adbpri app on port $ADBPRI_PORT"
PORT="$ADBPRI_PORT" exec node /app/server.js
