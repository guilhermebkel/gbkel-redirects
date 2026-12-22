# Deploying with CapRover

How a release of the redirect server reaches CapRover. The server is a Docker image in the GitHub Container Registry; CapRover only points at it (ADR 0006).

## What a release publishes

Run the `Release` workflow by hand (Actions, Release, Run workflow, on `main`) and pick `patch`, `minor`, `major` or `none` (`none` releases the current version as it is, or resumes a release whose tag exists but whose deploy failed). In one run it:

1. requires a green CI on the commit being released (`ci-green`); it does not run the checks again;
2. bumps `version` in `package.json`, commits `release: vX.Y.Z [skip ci]` to `main` and pushes the tag `vX.Y.Z`;
3. creates the GitHub release (generated notes) and pushes `ghcr.io/<owner>/gbkel-redirects` with the tags `1.2.3`, `1.2` and `latest`;
4. creates or updates the CapRover app (`CAPROVER_APP`): one instance, container port `3000`, force HTTPS, `ALIASES_URL` set to the raw `domainAliases.json` of `main`; then deploys that version.

When CapRover answers "Another operation still in progress" (it is still busy with an earlier build or update and applied nothing), the deploy action sends the same request again every 30 seconds, up to 10 attempts. Any other refusal fails the deploy at once, with the reason CapRover gave.

The version commit is pushed by `github-actions[bot]`, so a rule that blocks direct pushes to `main` has to let that bot through. Every pull request also builds the image (without pushing it), starts it and checks `/healthz` and one redirect, so a broken `Dockerfile` fails the PR and not the release.

## Settings of the repository

| Where | Name | Value |
| --- | --- | --- |
| Variable | `CAPROVER_URL` | the dashboard, `https://captain.<root domain>` |
| Variable | `CAPROVER_APP` | the app name, for example `gbkel-redirects` |
| Secret | `CAPROVER_PASSWORD` | the CapRover password |
| Secret | `CLOUDFLARE_API_TOKEN` | a Cloudflare API token with `Zone > DNS > Edit` on the zone only |
| Variable | `CLOUDFLARE_ZONE` | the zone **name**, for example `guilherr.me` (not the zone id) |
| Variable | `CLOUDFLARE_CNAME_TARGET` | the host every claimed alias points to, for example the CapRover dashboard host |

The package starts private on GitHub: make it public (Packages, the package, Package settings, Change visibility) or give CapRover a registry login with `read:packages`.

## First time, in order

1. Merge.
2. Set the variables and secrets above.
3. Run `Release`: it creates the CapRover app, deploys the image and the GTM proxy, and syncs the domains. Make both packages (`gbkel-redirects` and `gtm-proxy`) public.
4. Claim a first host (`"adapters": ["caprover"]`), merge and run `Release` again: the `sync-domains` job points its DNS and registers the domain.

## Changing an alias

Edit `domainAliases.json` and merge to `main`. The server reloads the file from `ALIASES_URL` every `ALIASES_RELOAD_SECONDS` (300 by default), so a new redirect works within five minutes with no release; a reload that fails keeps the previous aliases.

The DNS and the CapRover custom domains change only when you run `Release`: its `sync-domains` job registers new hosts as custom domains of the app (and turns SSL on), and removes the hosts that left the file. A host that needs its own DNS or certificate is not served until that release runs.

Only the aliases that list `"caprover"` in `adapters` are moved (`docs/adapters.md`). For each one the `sync-domains` job of `Release` runs, in order:

1. **Cloudflare:** creates (or repoints) a CNAME from the host to `CLOUDFLARE_CNAME_TARGET`, with the Cloudflare proxy off, so CapRover can issue its own certificate. It never deletes a record, and it stops if the host has a non-CNAME record.
2. **CapRover:** adds the host as a custom domain of the app and turns SSL on, retrying a few times while the new record reaches the resolver; hosts no longer claimed are removed from the app.

### Moving a host that already serves a site

A host with a live site (a CNAME to GitHub Pages or Cloudflare Pages) moves in this order. The `cloudflare` step only repoints a CNAME: it never deletes a record and stops at a host with another record type, so the old custom domain has to go first.

1. Remove the custom domain from the old project (GitHub Pages, Cloudflare Pages) by hand, so the host is free and nothing serves it.
2. Run `Sync domains` (or `Release`): the CNAME now points to `CLOUDFLARE_CNAME_TARGET` and CapRover registers the host.
3. Activate the aliases only once their new destinations are live. The redirect answers at once; a destination that is down gives its visitors an error.

The three game hosts (`uno`, `zerod` and `pebo` under `guilherr.me`) follow this order: their aliases redirect to `ultimatenostalgiaonline.com` (the root and `/*`, path and query kept), and they are claimed for `caprover` only.

There is no manual DNS step for a host in the Cloudflare zone. For a host outside it, use the `adapters` list only after pointing its DNS yourself, and expect the `cloudflare` step to refuse it. Run `Release` again with `bump` `none` after fixing anything: it resumes from the existing tag.

## The server

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | the port in the container (CapRover's container port) |
| `HOST` | `0.0.0.0` | the address it listens on |
| `ALIASES_URL` | none | where to download the alias file; when empty, the file baked into the image is used |
| `ALIASES_FILE` | `domainAliases.json` | the file read at start, and the fallback |
| `ALIASES_RELOAD_SECONDS` | `300` | how often `ALIASES_URL` is read again; `0` turns the reload off |

The image carries `static/` and `pages/`: aliases that point to a local path (`/static/...`, `/pages/mail`) are served from them, and `/redirects.html` is built from the aliases it has loaded. Nothing outside those folders is served.

`/healthz` answers `200` for any host that no alias claims. An unknown host gets `404`; an origin that is down gets `502` with an empty body. The server runs locally with `node src/Setup/ServerSetup.ts`, and `curl -H "Host: linkedin.guilherr.me" http://localhost:3000/` shows a redirect.

## The GTM proxy

A second CapRover app, `gtm-proxy`, runs the proxy that serves Google Tag Manager and Analytics from our own host (`dnnspaul/go-gtm-ga-proxy`, MIT; ADR 0008, ADR 0009). The `gtm-proxy-image` job of `Release` builds its image from a pinned upstream commit with `docker/gtm-proxy.Dockerfile`, pushes it to `ghcr.io/<owner>/gtm-proxy` tagged with the commit and `latest`, and the `gtm-proxy-deploy` job creates or updates the app (container port `8080`) and sets its variables. It runs in every release; to build another upstream commit, fill `proxy-ref` when you run `Release`. It reuses `CAPROVER_URL` and `CAPROVER_PASSWORD` and needs no variable of its own. To move to a newer upstream version, change `UPSTREAM_REF` in `release.yml` (a pull request, so the change is reviewed). The app does not force HTTPS, since nothing reaches it from outside: only the redirect server calls it, inside the CapRover network. When CapRover refuses a step, the job fails with its reason in an `::error::` line.

The package starts private on GitHub: after the first run make `gtm-proxy` public (Packages, the package, Package settings, Change visibility) and run `Release` again with `bump` `none`, or CapRover answers `unauthorized` when it pulls the image.

The proxy has no public domain of its own. The host `cdn.guilherr.me` is an alias in `domainAliases.json` that the redirect server forwards to `http://srv-captain--gtm-proxy:8080` (`srv-captain--<app>` is how CapRover apps reach each other), so `sync-domains` points its DNS and registers its certificate like any other claimed host. The redirect server passes the visitor's `X-Forwarded-For`, the cookies and the 302 of `/r/collect` through unchanged. Deploy the proxy before you load `static/js/gbkel.js` on a site.

The sites do not call the proxy by name: they load `static/js/gbkel.js`, which loads `https://cdn.guilherr.me/assets/boot.js?id=G-EDCB7MNEED` (GA4 through the proxy) and the widget, and has no Tag Manager container (ADR 0010, ADR 0012). It also declares `window.gbkel.track(event, parameters)` and listens for the `data-track-event`, `data-track-hover` and `data-track-param-*` attributes, so the sites send events without a script of their own (ADR 0011). The proxy only serves the ids listed in `GTM_IDS`, so a new GA4 stream is added there, in the workflow and in `gbkel.js`. The file names and endpoints in the workflow are deliberately neutral, since filter lists match `gtm`, `gtag`, `analytics` and `collect` in a URL. Renaming the host, the app, a file name or the GA4 id means editing the alias, the workflow and `static/js/gbkel.js` together; `scripts/gbkel.test.mjs` fails when they drift apart.
## Rolling back

Deploy an older tag in CapRover (App Configs, Deploy via image name: `ghcr.io/<owner>/gbkel-redirects:1.2.3`).
