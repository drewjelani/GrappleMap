# Vendored third-party JavaScript

The web pages load these from the site root instead of from CDNs. They are committed so the
build is reproducible and needs no network access for them. `scripts/install-pages.sh` copies
them into the site.

| File | Version | Source | License | sha256 |
|---|---|---|---|---|
| `babylon.js` | babylonjs 4.2.2 | https://cdn.jsdelivr.net/npm/babylonjs@4.2.2/babylon.js | Apache-2.0 | `921aa838ec6ea567ab7362dc3fec593987da0827f354b2d43fda44632950c41f` |
| `d3.v3.min.js` | d3 3.5.17 | https://cdn.jsdelivr.net/npm/d3@3.5.17/d3.min.js | BSD-3-Clause | `76c39718d1c0a3fb321676b3b7e29306c0907919a5716d5728bd1b08ae0169e7` |
| `sorttable.js` | sorttable v2, commit `384ec67` | https://github.com/stuartlangridge/sorttable (`sorttable/sorttable.js`) | X11/MIT | `9b4437d7c0f1dd90b4f42fe20cac3e2b054fccf0e8fd82455fda6622e8fbea31` |

Upstream's `install-pages.sh` used to download Babylon's "preview release" from GitHub master.
That URL no longer exists, and the pages work with 4.2.2. `hand.js` is no longer fetched: no page
references it.
