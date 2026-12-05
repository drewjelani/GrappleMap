# GrappleMap web packages

npm workspace (Node 24+) for the TypeScript side of GrappleMap:

| Path                                           | What                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [`packages/data`](packages/data/README.md)     | `@grapplemap/data`: types, loader, GrappleMap.txt decoder, pose math, graph and tag queries |
| [`packages/player`](packages/player/README.md) | `@grapplemap/player`: React (react-three-fiber) stick-figure player                         |
| `packages/demo`                                | Private Vite app: pick a position/transition and play it (manual check + Playwright test)   |
| [`app`](app/README.md)                         | The GrappleMap web app at `/grapplemap/`: search, position pages, composer, explorer        |
| `scripts/build-sqlite.ts`                      | `grapplemap.json` → `grapplemap.sqlite` ([schema](../doc/sqlite-format.md))                 |

```bash
cd web
npm ci
# grapplemap.json: docker build --target site --output type=local,dest=../out ..   (or set GM_JSON)
npm run check        # Biome (lint + format)
npm run typecheck
npm test             # Vitest
npm run build        # packages (tsc -b) + demo + app (vite)
npm run e2e          # Playwright against the built demo and app (npx playwright install chromium once)
npm run dev -w @grapplemap/demo
npm run dev -w @grapplemap/app     # http://localhost:5174/grapplemap/
node scripts/build-sqlite.ts --out grapplemap.sqlite
```

CI: `.github/workflows/web.yml`. Pushes to master publish `grapplemap.json` and
`grapplemap.sqlite` to the rolling [`data-latest`](https://github.com/drewjelani/GrappleMap/releases/tag/data-latest) release.
