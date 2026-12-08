# 0012. The gbkel.js loader stops loading AdSense

Status: accepted (2026-12-08); removes the AdSense loading that ADR 0010 put in `gbkel.js`

## Context

ADR 0010 made `static/js/gbkel.js` load AdSense next to GA4 and the UNO widget, on every host that is not local. The owner of the repository decided to drop AdSense from the loader.

## Decision

`gbkel.js` no longer loads AdSense: there is no AdSense script URL, no loader function and no call to it. GA4 (through the proxy, ADR 0010), the tracking API (ADR 0011) and the UNO widget are unchanged. The `gbkel.js` tests assert that no AdSense URL is requested on any host.

ADR 0010 is not edited: its decision for the rest of the loader still holds, and this ADR replaces its AdSense part.
