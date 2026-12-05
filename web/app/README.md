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

| Route                         | Page                                                                  | Old forms (redirected)               |
| ----------------------------- | --------------------------------------------------------------------- | ------------------------------------ |
| `/` (`/index.html`)           | Search: tag include/exclude with refinement counts, text, view, pages | `?tag1,-tag2` (unchanged)            |
| `/position/p_kmxsd9z9?v=e`    | Position: player, details, incoming/outgoing transitions              | `/position/0`, `res/p0e.html`        |
| `/composer/?t_…,-t_…`, `?p_…` | Composer: drill chains, append/prepend, play, random drill, share     | `composer/index.html?12,-34`, `?p12` |
| `/explorer/?p_…,p_…`          | Explorer: neighbourhood graph, tap to move, player                    | `explorer/index.html?600,601`        |
| `/editor/`                    | The legacy wasm editor (static, not part of the app)                  |                                      |

Search adds `q=` (text), `v=` (view code, default `e`), `pp=`/`tp=` (1-based pages) after the
legacy tag list: `?side_control,-top_kneeling&q=kimura&v=W&pp=2`.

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
