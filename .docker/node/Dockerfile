FROM node:26-alpine

RUN apk add --no-cache git

# How this runtime starts is the preset's business: compose runs
# apps/.stack/start-app and apps/.stack/start-worker, which the preset ships.
WORKDIR /workspace
