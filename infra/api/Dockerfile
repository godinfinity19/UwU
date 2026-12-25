# Node alone. The app is not in here: a release is a folder mounted read-only beside it (compose.yaml), so a new one, and
# the way back to the last one, neither builds nor fetches anything.
#
# Built once by install.sh and again when this file changes. The digest is the image; the tag before it only says which.
FROM node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

# what installs programs has no work here, and is the first thing a break-in would reach for
RUN rm -rf /opt/yarn-* /usr/local/lib/node_modules /usr/local/include/node \
  /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY --chmod=0755 health.sh /usr/local/bin/uwu-health
COPY --chmod=0755 run.sh /usr/local/bin/uwu-run

# Whoever starts it: this image is our own server, which the app reads to find its way to what only Cloudflare holds.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 UWU_SERVED_BY=ovh
USER 10002:10002
WORKDIR /release
ENTRYPOINT []
CMD ["uwu-run", "node", "front.cjs"]
