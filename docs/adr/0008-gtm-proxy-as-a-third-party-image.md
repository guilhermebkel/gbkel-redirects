# 0008. The GTM proxy is a third-party image that a workflow points CapRover at

Status: accepted (2026-11-28)

## Context

Tracking blockers match the URLs of Google Tag Manager and Google Analytics, so loading them from our own host makes them less likely to be blocked. `dnnspaul/go-gtm-ga-proxy` does that and publishes an image. Its names (files, folder, collect paths, cookie) are all configurable, and the default-looking ones (`gtm`, `ga`, `collect`) are what the filter lists match.

## Decision

The `Deploy GTM proxy` workflow creates or updates a CapRover app that runs the upstream image, through the same `caprover-deploy` action as the redirect server, with neutral names and the GTM container restricted to ours. The sites load `static/js/gbkel.js`, which is `static/js/gtm.js` with the source changed to the proxy, so the page keeps one script tag on a host we already serve and the proxy host appears in one file. We do not fork or build the image.

## Consequences

- A change to a name or an endpoint is one pull request that edits the workflow and `gbkel.js`; a test fails if they drift apart.
- The app name is the first label of the proxy host, so a name with `gtm` in it puts `gtm` back in the URL.
- The image is pulled from `latest` when the workflow runs, so upstream changes arrive on a run, not on a schedule; a tag or digest can be given when running it by hand.
- The image is only built for linux/amd64, so the CapRover host must be amd64.
- If the upstream project goes away, the deploy keeps working from the last image CapRover has, and the choices are to pin a copy in GHCR or to fork.
