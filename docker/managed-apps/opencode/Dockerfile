FROM node:22-alpine

RUN apk add --no-cache openssh bash curl git && \
    rm -f /etc/ssh/ssh_host_* && \
    npm install -g opencode-ai@latest && \
    npm cache clean --force
