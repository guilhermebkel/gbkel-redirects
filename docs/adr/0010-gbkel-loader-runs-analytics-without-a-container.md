# 0010. The gbkel.js loader runs analytics itself, without a Tag Manager container

Status: accepted (2026-11-28)

## Context

ADR 0008 serves Google Tag Manager from our own host, and `static/js/gbkel.js` was a copy of the old `gtm.js` that loaded the container `GTM-W4RVNG3` through it. The published container held no GA4 tag: its Universal Analytics tags stopped collecting in 2023, and the rest was AdSense, a cache refresh for the hub, and tags that only logged. The sites push events into `dataLayer` (`game_card_click`, `language_change`, ...) for a GA4 tag that was never published, and the container lived in a web UI outside the repository, with no review, test or history.

## Decision

`gbkel.js` does what the container did, in code that is linted like the rest of the repository. It loads `gtag.js` for the GA4 stream `G-EDCB7MNEED` through the proxy (`/assets/boot.js`), loads AdSense, adds the UNO widget on the game hosts, and clears the legacy uno cache (`refreshLegacyUnoCache`) in the browsers of old visitors of `uno.guilherr.me` when `LEGACY_UNO_CACHE_VERSION` changes. GA4 sends page views and history changes itself (enhanced measurement), so no tag is needed for a single-page app. Once `gtag.js` has loaded, a wrapper on `dataLayer.push` turns each plain `{ event, ...parameters }` object into `gtag("event", event, parameters)`, so the sites keep pushing the same objects. Events that start with `gtm.` are ignored.

The proxy accepts the GA4 id next to the container id (`GTM_IDS`), and the container id stays until no site loads `gtm.js` any more.

## Consequences

- A tag change is a pull request with a test, a release of this repository and no click in the Tag Manager panel; there is no preview mode and no way to change a tag without a release.
- Adding a host-specific task is one entry in `HOST_TO_TASKS`.
- `static/js/gbkel.js` is inside lint (`.oxlintrc.json` and `eslint.config.mjs` re-include it); the other files of `static/` stay outside.
- Debug on `localhost` is `?gbkel_debug`, replacing `?gtm_debug`.
- Custom dimensions in GA4 for the event parameters are still configured in the GA4 panel.
- `static/js/gtm.js`, `static/js/sw-cache.js` and the container id `W4RVNG3` in `GTM_IDS` are removed in a later pull request, when no site loads them.

## Amendment (2026-12-23)

The games moved to `ultimatenostalgiaonline.com`: the UNO widget is now loaded from `https://ultimatenostalgiaonline.com/widget.js` on `zerod.ultimatenostalgiaonline.com` and `pebo.ultimatenostalgiaonline.com` (the only hosts in `HOST_TO_TASKS`). The old game hosts under `guilherr.me` only redirect, so `gbkel.js` does not run on them. The legacy uno cache task (`refreshLegacyUnoCache`, `LEGACY_UNO_CACHE_VERSION`) is removed: the old `uno.guilherr.me` host only redirects, so its browsers no longer run this loader. The decision above is otherwise unchanged; the paragraph that describes the widget and the legacy cache is read with this amendment.

## Amendment (2026-12-27): two more game hosts

`HOST_TO_TASKS` also loads the UNO widget (`loadUnoWidget`, `data-layout="tab"`) on `tilo.ultimatenostalgiaonline.com` and `abstruct.ultimatenostalgiaonline.com`. The hosts in `HOST_TO_TASKS` are now `zerod`, `pebo`, `tilo` and `abstruct` under `ultimatenostalgiaonline.com`; the sentence above that names only zerod and pebo is read with this list. The widget identifies its game by hostname, so the markup needs no `data-game`. Analytics still runs on every non-local host, the new ones included. The `guilherr.me` hosts of these games (`tilo.guilherr.me`, `abstruct.guilherr.me`) load neither the widget nor any task, and have no alias in `domainAliases.json` in this amendment.
