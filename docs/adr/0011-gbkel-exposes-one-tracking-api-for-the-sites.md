# 0011. gbkel.js exposes one tracking API for the sites

Status: accepted (2026-11-28)

## Context

ADR 0010 made `gbkel.js` send what the sites push into `dataLayer` as GA4 events. Each site still wrote its own code to push: zerod has `TrackingUtil.track`, the hub has `src/scripts/tracking.js` with its own click and hover listeners. Both add `locale`, both build the same `{ event, locale, ...parameters }` object, and each one copies the rules (the main and middle button, the hover limits) that only one of them needs to get right.

## Decision

`gbkel.js` declares `window.gbkel.track(event, parameters)`, on every host including `localhost`. It pushes `{ event, locale, ...parameters }` into `dataLayer`, where `locale` is `<html lang>` and a parameter named `locale` replaces it. The call works before analytics has loaded (the bridge of ADR 0010 sends what is already in the data layer) and on `localhost`, where it only fills the data layer. A site calls it as `window.gbkel?.track(...)`, so it keeps working when a blocker removes the script.

`gbkel.js` also listens at the document for declarative markup, so a static site tracks without code of its own:

- `data-track-event="<name>"`: a click (main or middle button) on the element or inside it sends `<name>`.
- `data-track-hover="<name>"`: a mouse over the element sends `<name>` with `duration_ms` when the pointer leaves, the page is hidden or the page is left. A hover under 500 ms is dropped, one is capped at 30 s, rounded to 100 ms, and an element sends at most five. Devices without hover send nothing.
- `data-track-param-<key>="<value>"` on the element or on any container adds the parameter `<key>` (hyphens become underscores, so `data-track-param-game-id` is `game_id`). The closest element wins.

Event names stay snake_case and at most 40 characters (the GA4 limit); each site documents its own catalog.

## Consequences

- A site no longer ships a tracking script: uno's `tracking.js` is replaced by attributes, and zerod's `TrackingUtil` calls `window.gbkel.track`.
- A site's tests check its markup or its calls; the behavior of clicks, hovers and the limits is tested once, in `scripts/gbkel.test.mjs`.
- A change to the attributes or to `window.gbkel` is a change to every site, so it is a release of this repository and a pull request in each site that uses it.
- A site that loads `gbkel.js` after the first event is fine; a site that never loads it tracks nothing, with no error.
