# The media service (ADR-098): Python, ffmpeg, and the few tools a clips run needs, each pinned to its bytes.
#
# Ubuntu 24.04 on purpose: its ffmpeg (6.1.1) is the one every figure of the content-repost prototype
# was measured with on customer zero. The base is pinned by digest, so a rebuild is the same image.
ARG BASE=ubuntu:24.04@sha256:fe81560990fae86dc4743202b2cb4d3df98d0bcf949173cecef15ce1127ef852

# What is fetched from outside is fetched here, checked against its hash, and only the result is copied on.
FROM ${BASE} AS tools
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-venv ca-certificates curl unzip \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --require-hashes --only-binary=:all: --no-deps -r /tmp/requirements.txt
# deno runs YouTube's player for yt-dlp (yt-dlp's own requirement since late 2025).
ARG DENO_VERSION=2.9.8
ARG DENO_SHA256=e890975bc2549807bbcc0b584ffafda72cc7c93349dd99c80483dd784f6c4609
RUN curl -fsSL -o /tmp/deno.zip "https://github.com/denoland/deno/releases/download/v${DENO_VERSION}/deno-x86_64-unknown-linux-gnu.zip" \
    && echo "${DENO_SHA256}  /tmp/deno.zip" | sha256sum -c - \
    && unzip -q /tmp/deno.zip -d /opt/bin && chmod 755 /opt/bin/deno
# YuNet finds the presenter's face; the same file the prototype framed its clips with.
ARG YUNET_SHA256=8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4
RUN mkdir -p /opt/models \
    && curl -fsSL -o /opt/models/face_detection_yunet.onnx \
       https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx \
    && echo "${YUNET_SHA256}  /opt/models/face_detection_yunet.onnx" | sha256sum -c -

FROM ${BASE}
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 ffmpeg fontconfig fonts-montserrat \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin uwu-media \
    # the service's home exists in the image and is its own, so the volume mounted there is born writable
    && install -d -o 10001 -g 10001 -m 700 /var/lib/uwu-media
COPY --from=tools /opt/venv /opt/venv
COPY --from=tools /opt/bin/deno /usr/local/bin/deno
COPY --from=tools /opt/models /srv/models
# Cairo Bold, the Arabic captions' face the owner approved on the first clips (SIL Open Font License, beside it).
COPY fonts/ /usr/local/share/fonts/uwu/
# certifi's bundle is what ffmpeg checks YouTube's certificate against when it fetches a section (clips/youtube.py):
# an image without it fails here, not at a customer's run.
RUN fc-cache -f \
    && /opt/venv/bin/python3 -c 'import certifi, cv2, numpy, yt_dlp; print("tools:", cv2.__version__, numpy.__version__, yt_dlp.version.__version__, certifi.where())' \
    && deno --version

WORKDIR /srv
COPY uwu_media ./uwu_media

# Never root, and nothing to write but its own volume: the compose file makes the rest read-only.
USER 10001
ENV PATH=/opt/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python3", "-c", "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=3).status == 200 else 1)"]

CMD ["python3", "-m", "uwu_media"]
