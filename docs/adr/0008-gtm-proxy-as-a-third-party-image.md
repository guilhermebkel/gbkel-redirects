# 0008. The GTM proxy is a third-party image that a workflow points CapRover at

Status: accepted (2026-11-28)

## Context

Tracking blockers match the URLs of Google Tag Manager and Google Analytics, so loading them from our own host makes them less likely to be blocked. `dnnspaul/go-gtm-ga-proxy` does that and publishes an image. Its names (files, folder, collect paths, cookie) are all configurable, and the default-looking ones (`gtm`, `ga`, `collect`) are what the filter lists match.

## Decision

The `gtm-proxy-image` and `gtm-proxy-deploy` jobs of the `Release` workflow create or update a CapRover app, `gtm-proxy`, that runs the upstream image, through the same `caprover-deploy` action as the redirect server, with neutral names and the GTM container restricted to ours. The app has no domain of its own: `cdn.guilherr.me` is an alias (a proxy, status 200) that the redirect server forwards to the app on the CapRover network, so the DNS and the certificate come from the sync that already exists. The sites load `static/js/gbkel.js`, which is `static/js/gtm.js` with the source changed to that host, so the page keeps one script tag on a host we serve and the proxy host appears in one file. We do not fork or build the image.

## Consequences

- A change to a name or an endpoint is one pull request that edits the alias, the workflow and `gbkel.js`; a test fails if they drift apart.
- The app name never appears in a URL the browser sees, so it can say what the app is. It does appear in the alias target, `srv-captain--gtm-proxy`.
- Every request passes through the redirect server on the way to the proxy: one extra hop, and no tracking without the redirect server. The loader already comes from it, so nothing new depends on it. The server forwards `X-Forwarded-For`, cookies and redirects as they are, which the proxy needs for the visitor's IP and its server-side cookie.
- The image is pulled from `latest` when the workflow runs, so upstream changes arrive on a run, not on a schedule; a tag or digest can be given when running it by hand.
- The image is only built for linux/amd64, so the CapRover host must be amd64.
- If the upstream project goes away, the deploy keeps working from the last image CapRover has, and the choices are to pin a copy in GHCR or to fork.
