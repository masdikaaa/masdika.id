FROM python:3.12-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PIP_NO_CACHE_DIR=1

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      openssh-server \
      ca-certificates \
      procps \
      bash \
      git \
      curl \
      nano \
      nodejs && \
    rm -rf /var/lib/apt/lists/* && \
    rm -f /etc/ssh/ssh_host_*

RUN python3 -m venv /opt/hermes/venv && \
    /opt/hermes/venv/bin/pip install --no-cache-dir --upgrade pip && \
    (/opt/hermes/venv/bin/pip install --no-cache-dir --upgrade "hermes-agent[web]" || \
     /opt/hermes/venv/bin/pip install --no-cache-dir --upgrade "hermes-agent" uvicorn fastapi)
