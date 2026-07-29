FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PORT=10000 \
    TS_STATE_DIR=/var/lib/tailscale \
    TS_SOCKET=/tmp/tailscaled.sock

RUN apt-get update && apt-get install -y --no-install-recommends \
    adb \
    ca-certificates \
    curl \
    dumb-init \
    iproute2 \
    jq \
    netcat-openbsd \
    procps \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://pkgs.tailscale.com/stable/debian/bookworm.noarmor.gpg | tee /usr/share/keyrings/tailscale-archive-keyring.gpg >/dev/null \
    && curl -fsSL https://pkgs.tailscale.com/stable/debian/bookworm.tailscale-keyring.list | tee /etc/apt/sources.list.d/tailscale.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends tailscale \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY server.js ui.html entrypoint.sh ./
RUN chmod +x /app/entrypoint.sh

EXPOSE 10000
ENTRYPOINT ["dumb-init", "--"]
CMD ["/app/entrypoint.sh"]
