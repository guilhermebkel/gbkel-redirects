# syntax=docker/dockerfile:1
# The GTM proxy (dnnspaul/go-gtm-ga-proxy, MIT). Build with the context set to a checkout of that repository: docker build -f docker/gtm-proxy.Dockerfile <checkout>

FROM golang:1.22-alpine3.20 AS builder
WORKDIR /src
COPY server /src
# Why: the upstream repository ignores server/go.sum, so a clean checkout has no checksum file and `go build` stops; -mod=mod writes it while building, and the Go checksum database still verifies each module.
RUN CGO_ENABLED=0 GOOS=linux GOFLAGS=-mod=mod go build -trimpath -ldflags="-s -w" -o /GoGtmGaProxy .

FROM alpine:3.20
LABEL org.opencontainers.image.description="GTM and GA first-party proxy, built from github.com/dnnspaul/go-gtm-ga-proxy (MIT)"
LABEL org.opencontainers.image.licenses="MIT"
EXPOSE 8080
RUN apk --no-cache add ca-certificates uglify-js curl && \
    addgroup -S docker -g 433 && \
    adduser -u 431 -S -g docker -h /app -s /sbin/nologin docker
USER docker
WORKDIR /app
COPY --from=builder /GoGtmGaProxy ./GoGtmGaProxy
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -f "http://localhost:8080/${JS_SUBDIRECTORY}/${GA_FILENAME}" || exit 1
CMD ["./GoGtmGaProxy"]
