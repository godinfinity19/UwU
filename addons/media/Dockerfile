# The media service (ADR-098): Python's standard library and ffmpeg, and nothing else to trust.
#
# Ubuntu 24.04 on purpose: its ffmpeg (6.1.1) is the one every figure of the content-repost prototype
# was measured with on customer zero. The base is pinned by digest, so a rebuild is the same image.
FROM ubuntu:24.04@sha256:fe81560990fae86dc4743202b2cb4d3df98d0bcf949173cecef15ce1127ef852

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin uwu-media \
    # the service's home exists in the image and is its own, so the volume mounted there is born writable
    && install -d -o 10001 -g 10001 -m 700 /var/lib/uwu-media

WORKDIR /srv
COPY uwu_media ./uwu_media

# Never root, and nothing to write but its own volume: the compose file makes the rest read-only.
USER 10001
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python3", "-c", "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=3).status == 200 else 1)"]

CMD ["python3", "-m", "uwu_media"]
