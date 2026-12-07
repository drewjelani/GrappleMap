# GrappleMap app

The GrappleMap web front end (modernization option 3): a React + TypeScript + Vite SPA served at
https://bjj.drewjelani.com/grapplemap/. It loads the export's `data/v2/index.json` once (format
v2, [doc/json-format.md](../../doc/json-format.md)), fetches a transition's frames only when it
plays, and renders everything live with [`@grapplemap/player`](../packages/player/README.md);
there are no pre-rendered images or videos. Logic lives in [`@grapplemap/data`](../packages/data/README.md) and `src/lib/` (pure,
Vitest in `test/`); components only render and wire events.

```bash
cd web
npm run dev -w @grapplemap/app      # http://localhost:5174/grapplemap/ (writes the export to public/data/v2/)
npm run build -w @grapplemap/app    # dist/
npm run e2e -w @grapplemap/app      # Playwright (desktop Chromium + Pixel 7) against `vite preview`
BASE_URL=http://localhost:8787/grapplemap/ npm run e2e -w @grapplemap/app   # against wrangler dev
```

## Routes

All URL state is in the query string. Positions and transitions are addressed by their stable
ids; the old index-based forms are resolved through the alias table (`legacy_index`) and
redirected, replacing the history entry, to the id form.

| Route                         | Page                                                                                                             | Old forms (redirected)               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `/` (`/index.html`)           | Search: ranked text search, "Start from" chips, recents, path entry, tag filters                                 | `?tag1,-tag2` (unchanged)            |
| `/position/p_kmxsd9z9?v=e`    | Position: player, details; tabs Moves from here / Ways in / Map (`tab=in\|map`), `m=`                            | `/position/0`, `res/p0e.html`        |
| `/path/?from=p_…&to=p_…`      | Path finder: two pickers, the shortest path (`shortestPath`) played, "Open in Drills"                            |                                      |
| `/move/t_02djpsvg?rev=1`      | Move: animated player (play/pause, scrub, speed, loop), from → to, performer, what next                          |                                      |
| `/composer/?t_…,-t_…`, `?p_…` | "Drills": current step highlighted, prev/next/loop step, add moves, Share; empty = start options + "Surprise me" | `composer/index.html?12,-34`, `?p12` |
| `/explorer/?p_…,p_…`          | Old Explorer links: redirect to the first (or last viewed) position's Map tab, else a picker                     | `explorer/index.html?600,601`        |
| `/editor/`                    | The wasm editor (static, not part of the app; in the header's "⋯" menu)                                          |                                      |

Search adds `q=` (text), `v=` (view code, default `e`), `pp=`/`tp=` (1-based pages) after the
legacy tag list: `?side_control,-top_kneeling&q=kimura&v=W&pp=2`. A move page's `d=` carries the
drill built so far ("What next" links), so "Add to drill" opens the composer with the move appended;
drills are links only, nothing is stored. localStorage keeps the last position viewed
(`grapplemap:last-position`, for old explorer links), the recent positions and moves on the home page
(`grapplemap:recent`, at most 8) and "I'm playing Top/Bottom" (`grapplemap:playing-as`: your moves
first, the opponent's collapsed, the camera turned so you are nearest; unset = both).

Search ranking, stopwords and typo tolerance are `rankedSearch` / `suggestCorrection` in
`@grapplemap/data` (`search.ts`).

## First paint

The header, the search box and the "Start from" chips are in the main chunk and render before the
database arrives; `index.html` preloads the index so it downloads in parallel with the scripts,
and a progress bar (index size from the export manifest, at build time) stands in for the
results. The results, the other pages and three.js load as separate chunks.

The app loads content-addressed copies of the index and the detail labels,
`data/v2/index.<hash>.json` and `data/v2/details.<hash>.json` (hash = the first 8 hex digits of
the file's SHA-256 in `manifest.json`): `export-data.ts` writes them next to the export and
`vite.config.ts` bakes their names into the build and the preload, so they are cached forever
(`cloudflare/_headers`). The stable `index.json` and `details.json` are still served, for
external users of the published data.

## Players, colours and touch

Every big player is wrapped in `PlayerFrame`: a legend (red = top, blue = bottom, the database's
convention, see doc/json-format.md "Players"; for a sweep it says how the roles swap), the view
buttons and "Reset view". On touch screens one finger scrolls the page and two fingers orbit
(`GrappleMapPlayer` `touchScroll`). Moves are grouped by performer ("Top's options" /
"Bottom's options") with `groupStepsByPerformer` from `@grapplemap/data`.

## Thumbnails

Result grids and transition lists can show 40+ figures at once, more than the ~16 WebGL contexts
a browser allows. `src/thumbs/` therefore uses **one shared canvas** (`ThumbnailCanvas`), fixed
behind the page, and a drei `<View>` per thumbnail (`Thumbnail`): each thumbnail is a transparent
box, and its scene is drawn into the matching rectangle of the shared canvas.

- `frameloop="demand"`: nothing is drawn while idle. Frames are requested on scroll, resize and
  layout changes, and every frame only while a thumbnail animates.
- Transitions animate while hovered (mouse) or while mostly visible (touch devices), never with
  `prefers-reduced-motion`. Until then a transition shows its first pose, computed from the
  index alone; its frames file is fetched only when it starts to animate. Off-screen Views are
  skipped by drei.
- The page background must stay on `<html>` only; anything opaque painted over a thumbnail box
  hides it (that is also what keeps the sticky header on top).
- `performance.mark("gm:first-thumbnail")` marks the first drawn thumbnail (used by the perf test).

Big players (position, composer, explorer) are ordinary `GrappleMapPlayer`s with their own canvas.
