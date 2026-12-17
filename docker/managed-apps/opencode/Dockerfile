FROM node:22-alpine

ARG APP_VERSION=1.19.6

RUN apk add --no-cache openssh bash curl git && \
    rm -f /etc/ssh/ssh_host_* && \
    npm install -g "opencode-ai@${APP_VERSION}" && \
    npm cache clean --force
