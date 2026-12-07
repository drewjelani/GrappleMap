# @grapplemap/player

React components that draw GrappleMap's stick figures and play transitions, built on
react-three-fiber + drei. All pose math, timing, views and geometry come from
[`@grapplemap/data`](../data/README.md); this package only renders.

Peer dependencies: `react` 19, `three`, `@react-three/fiber` 9, `@react-three/drei` 10.

```tsx
import { loadGrappleMap } from "@grapplemap/data";
import { GrappleMapPlayer, GrappleMapPose } from "@grapplemap/player";

const db = await loadGrappleMap("https://bjj.drewjelani.com/grapplemap/data/v2/index.json");
<GrappleMapPlayer db={db} transition="t_02djpsvg" style={{ height: 400 }} />
<GrappleMapPlayer db={db} transition="t_02djpsvg" reverse view={{ heading: 0, mirror: true }} speed={0.5} />
<GrappleMapPlayer db={db} steps={parseSteps("t_02djpsvg,-t_02fy2v7q")} loop={false} />
<GrappleMapPlayer db={db} position="p_kmxsd9z9" />
<GrappleMapPose db={db} position="p_kmxsd9z9" controls={false} />
```

Ids are the stable ids of the v2 export (`doc/json-format.md`). The players fetch the frames
they need on mount (`db.frames`, cached per transition) and show the first pose until they
arrive.

The canvas fills its parent (give the parent or `style`/`className` a height). Orbit, zoom and
pan work with mouse and touch (drei `OrbitControls`). The look follows the legacy renderer: red
and blue players, joint spheres plus tapered limb cylinders with the original radii, a 0.5 m
mat grid, white background, the thumbnail cameras (`viewCamera`), and the composer's pacing
and easing (`PLAYBACK_TIMING`).

## API

- `GrappleMapPlayer(props)` — own `<Canvas>`. Props: `db: GrappleMapDb`; exactly one of
  `transition: TransitionId` (+ `reverse?: boolean`), `position: PositionId`, or `steps: Step[]`;
  `view?: View` (default `DEFAULT_VIEW`, "e"; `view.mirror` mirrors the scene);
  `playing?` (true), `speed?` (1), `loop?` (true), `controls?` (true),
  `follow?` (false; the camera glides after the players, for long `steps`), `touchScroll?` (false;
  on touch screens one finger scrolls the page and two fingers orbit/zoom), `resetKey?` (change it
  to put the camera back), `clock?: PlaybackClock` (`{ time, duration }` in ms, shared with the
  caller for scrubbers: read it, or set `time` to seek), `className?`, `style?`. Detail layer
  (opt-in, [doc/details-format.md](../../../doc/details-format.md)): `details?: DetailsDb`
  draws the labels of the position or transition (hand shapes, head and foot cues, contact
  markers), `highlightDetail?: string | null` (a label id, drawn green), `detailMarkers?` (true).
- `GrappleMapPose(props)` — static pose, `frameloop="demand"` (no render loop while idle).
  Props: `db`; `position: PositionId` or `pose: Pose`; `view?`, `controls?`, `touchScroll?`,
  `resetKey?`, `className?`, `style?`, and the detail props (positions only).
- `GrappleMapScene(props)` — the scene without a canvas, for use inside your own `<Canvas>` or
  a drei `<View>`: `frames: readonly Pose[]`, `view?`, `playing?`, `speed?`, `loop?`,
  `controls?`, `follow?` (false), `grid?` (true), `background?: string | null` (white; null = none),
  `makeDefaultCamera?` (true), `details?: SceneDetails` (`{ labels: ResolvedDetail[], highlight?,
  markers?, heads? }`, from `resolveDetails` for the same frames), `children?`.
- `useGrappleMapFrames(db, target, view, { load = true }): Pose[]` — memoized `playbackFrames`
  for `{ kind: "position" | "transition" | "steps" | "pose", … }`, with `view.mirror` applied.
  Loads the transitions' frames lazily; until they are there (or with `load: false`) it returns
  one still (`playbackPreview`: the start position as the transition begins).
- `FigureMesh` — the underlying three.js object (`new FigureMesh(pose)`, `.group`,
  `.update(pose)`, `.hideJoints(player, joints)`, `.dispose()`), if you need the figures outside
  React. `DetailMesh` (`.update(pose, detailOverlay(…), { markers, heads })`) is the detail
  layer's, with `DETAIL_COLORS`.

## Many small instances (search thumbnails)

Browsers cap live WebGL contexts at about 16, so a grid of `<GrappleMapPlayer>`s (one canvas
each) does not scale. Recommended approach:

1. **One shared canvas with drei `<View>`** (preferred). Render a single full-page `<Canvas>`
   with `eventSource` set to the page root, and put each thumbnail in a `<View>` tracking a
   placeholder `<div>`; inside each View render `<GrappleMapScene frames={…} view={…}
   controls={false} playing={hovered} />`. Each `GrappleMapScene` brings its own camera
   (`makeDefaultCamera` makes it the View's default). Frames come from `useGrappleMapFrames`,
   so a thumbnail costs one `FigureMesh` (2 draw calls per player) and nothing per frame when
   paused. Only visible Views render.
2. **Snapshots** for very long lists: render each pose once in a single offscreen
   `<Canvas gl={{ preserveDrawingBuffer: true }}>` and cache `canvas.toDataURL()` per
   (transition, view) as an `<img>`; animate only the hovered item with a real player.

Neither is built in yet: the components above are the building blocks, and the app decides the
layout.
