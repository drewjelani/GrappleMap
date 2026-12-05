# GrappleMap web packages

npm workspace (Node 24+) for the TypeScript side of GrappleMap:

| Path                                           | What                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [`packages/data`](packages/data/README.md)     | `@grapplemap/data`: types, loader, GrappleMap.txt decoder, pose math, graph and tag queries |
| [`packages/player`](packages/player/README.md) | `@grapplemap/player`: React (react-three-fiber) stick-figure player                         |
| `packages/demo`                                | Private Vite app: pick a position/transition and play it (manual check + Playwright test)   |
| [`app`](app/README.md)                         | The GrappleMap web app at `/grapplemap/`: search, position pages, composer, explorer        |
| `scripts/export.ts`                            | `GrappleMap.txt` → export v2 (`index.json` + frames, [format](../doc/json-format.md))       |
| `scripts/ids.ts`                               | Stable ids: carry `../data/ids.json` over to a changed `GrappleMap.txt` (re-identification) |
| `scripts/build-sqlite.ts`                      | Export v2 → `grapplemap.sqlite` ([schema](../doc/sqlite-format.md))                         |

```bash
cd web
npm ci
npm run check        # Biome (lint + format)
npm run typecheck
npm test             # Vitest
npm run build        # packages (tsc -b) + demo + app (vite); writes the export into the app/demo
npm run e2e          # Playwright against the built demo and app (npx playwright install chromium once)
npm run dev -w @grapplemap/demo
npm run dev -w @grapplemap/app     # http://localhost:5174/grapplemap/

npm run export                                      # export v2 → ../out/v2/ (--out <dir>)
npm run build:sqlite -- --out grapplemap.sqlite     # or: --export ../out/v2
npm run ids                                         # after editing GrappleMap.txt (then commit ../data/ids.json)
npm run ids:check                                   # exit 1 if ../data/ids.json is out of date
```

Nothing here needs the C++ build. The only optional input is `grapplemap.json` v1 from the C++
`grapplemap-tojson`, for the parity tests; it comes with the editor bundle
(`../out/editor-bundle/tojson/grapplemap.json`, or set `GM_JSON`; see
[doc/dev.md](../doc/dev.md)). Without it they are skipped.

Ids live in `../data/`: `ids.json` (current ids + fingerprints, retired ids; rewritten by
`npm run ids`) and `legacy-index.json` (the frozen alias table for old index-based URLs; never
regenerated). The export fails if `ids.json` doesn't match `GrappleMap.txt`.

The Cloudflare site (the app, `data/v2/` and the wasm editor at `/grapplemap/editor/`):

```bash
npm run cf:prepare -- ../out/editor-bundle/editor   # lay out ../cloudflare/dist (after npm run build)
npm run cf:dev                                       # wrangler dev at http://localhost:8787/grapplemap/
(cd app && BASE_URL=http://localhost:8787/grapplemap/ npx playwright test)   # incl. e2e/site.spec.ts
```

CI: `.github/workflows/ci.yml` (and `editor.yml`, see [doc/dev.md](../doc/dev.md)). Pushes to
master deploy to Cloudflare and publish the exports to the rolling
[`data-latest`](https://github.com/drewjelani/GrappleMap/releases/tag/data-latest) release.
