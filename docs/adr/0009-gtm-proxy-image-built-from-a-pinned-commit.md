# 0009. The GTM proxy image is built by our workflow from a pinned upstream commit

Status: accepted (2026-11-28); replaces the image decision of 0008 (the alias and the neutral names stand)

## Context

ADR 0008 pointed CapRover at the upstream image. CapRover could not pull it: GHCR answers `401 unauthorized` for `ghcr.io/dnnspaul/go-gtm-ga-proxy`, so that package is private or was never published. Building it ourselves from the upstream `Dockerfile` also fails on a clean checkout, because the repository ignores `server/go.sum` and `go build` stops on the missing checksums.

## Decision

The `gtm-proxy-image` and `gtm-proxy-deploy` jobs of the `Release` workflow check out `dnnspaul/go-gtm-ga-proxy` at a commit pinned in the workflow (`UPSTREAM_REF`), build it with our `docker/gtm-proxy.Dockerfile` (the upstream one plus `-mod=mod`, so the build writes `go.sum` and the Go checksum database still verifies each module), push the image to `ghcr.io/<owner>/gtm-proxy` and deploy that image by its commit tag. The licence of the upstream code is MIT; the image says where it came from.

## Consequences

- The image is ours, so a rollback is a deploy of an older tag, and an upstream change reaches production only by editing `UPSTREAM_REF` in a pull request.
- A new package starts private: it must be made public once, or CapRover needs a registry login.
- The runtime stage copies the upstream one (user, health check, port); if upstream changes it, our Dockerfile does not follow until someone updates it.
- The build needs the network for Go modules, so it runs in CI and not on CapRover (ADR 0006 holds).
- If upstream publishes a working image or adds `go.sum`, this decision can go back to pointing at their image.
