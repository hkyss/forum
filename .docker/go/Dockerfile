FROM golang:1.26-alpine

RUN apk add --no-cache git

# Module and build caches live on the app-cache volume so a rebuild after
# `devctl down` does not re-download the world.
ENV GOPATH=/workspace/.cache/go \
    GOCACHE=/workspace/.cache/go-build

# Alpine's /etc/profile overwrites PATH, so a login shell -- which is what the
# Makefile targets and `devctl exec ... -- sh -lc` use -- loses the toolchain.
RUN echo 'export PATH="$GOPATH/bin:/usr/local/go/bin:$PATH"' > /etc/profile.d/go.sh

# How this runtime starts is the preset's business: compose runs
# apps/.stack/start-app and apps/.stack/start-worker, which the preset ships.
WORKDIR /workspace
