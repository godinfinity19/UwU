# Reels Factory media-worker: Node (HTTP API) + ffmpeg + yt-dlp (pip) +
# bgutil PO-token plugin + Deno (yt-dlp's JS runtime for YouTube challenges).
FROM node:20-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip ca-certificates curl unzip \
  && pip3 install --break-system-packages --no-cache-dir -U yt-dlp bgutil-ytdlp-pot-provider pycryptodomex \
  && ARCH="$(uname -m)" \
  && if [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then DENO_ARCH="aarch64"; else DENO_ARCH="x86_64"; fi \
  && curl -fsSL "https://github.com/denoland/deno/releases/latest/download/deno-${DENO_ARCH}-unknown-linux-gnu.zip" -o /tmp/deno.zip \
  && unzip -o /tmp/deno.zip -d /usr/local/bin \
  && chmod +x /usr/local/bin/deno \
  && rm /tmp/deno.zip \
  && apt-get purge -y curl unzip \
  && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
COPY server.mjs s3.mjs ./

ENV NODE_ENV=production
ENV DATA_DIR=/data
EXPOSE 8080
CMD ["node", "server.mjs"]
