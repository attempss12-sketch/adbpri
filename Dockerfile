# adbpri + 9Router, served over Tailscale (userspace networking).
#
# What runs in this image:
#   * tailscaled (userspace networking) + `tailscale up` with $TS_AUTHKEY
#   * the adbpri Node app (Android phone control UI + MCP server over ADB)
#     on its own internal port (default 10000, reachable over the tailnet)
#   * the 9Router dashboard, copied from the official decolua/9router image,
#     on Render's $PORT, so it answers the service's public URL and is also
#     reachable over the tailnet.
FROM decolua/9router:latest AS nine-router

FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive PORT=10000 TS_STATE_DIR=/var/lib/tailscale TS_SOCKET=/tmp/tailscaled.sock

RUN apt-get update && apt-get install -y --no-install-recommends adb ca-certificates curl dumb-init ffmpeg iproute2 jq netcat-openbsd procps && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://pkgs.tailscale.com/stable/debian/bookworm.noarmor.gpg | tee /usr/share/keyrings/tailscale-archive-keyring.gpg >/dev/null && curl -fsSL https://pkgs.tailscale.com/stable/debian/bookworm.tailscale-keyring.list | tee /etc/apt/sources.list.d/tailscale.list && apt-get update && apt-get install -y --no-install-recommends tailscale && rm -rf /var/lib/apt/lists/*

# 9Router app, copied from the official image. That image is built on
# Alpine (musl libc), so the Next.js standalone server needs the glibc SWC
# binding to run on this Debian image; install the version that matches the
# bundled Next.js package.
COPY --from=nine-router /app /app/9router
RUN mkdir -p /app/data && ln -sfn /app/9router/data-home /root/.9router \
 && NEXT_VER="$(node -p "require('/app/9router/node_modules/next/package.json').version")" \
 && echo "Installing glibc SWC binding for Next.js $NEXT_VER" \
 && cd /tmp && npm pack "@next/swc-linux-x64-gnu@${NEXT_VER}" \
 && tar -xzf "/tmp/next-swc-linux-x64-gnu-${NEXT_VER}.tgz" -C /app/9router/node_modules/@next \
 && mv /app/9router/node_modules/@next/package /app/9router/node_modules/@next/swc-linux-x64-gnu \
 && rm -f "/tmp/next-swc-linux-x64-gnu-${NEXT_VER}.tgz"

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ui.html entrypoint.sh ./
RUN chmod +x /app/entrypoint.sh
EXPOSE 10000
ENTRYPOINT ["dumb-init", "--"]
CMD ["/app/entrypoint.sh"]
