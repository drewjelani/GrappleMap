# @grapplemap/data

Typed access to GrappleMap's data: the `grapplemap.json` types and loader, a decoder for the raw
`GrappleMap.txt` format, pose math (reorientation, mirroring, interpolation), legacy playback
timing, view/camera presets, figure geometry, graph helpers and the search page's tag queries.
Pure TypeScript, no runtime dependencies, no DOM needed (except `fetch` in `loadGrappleMap`).

The JSON format is specified in [`doc/json-format.md`](../../../doc/json-format.md) (format
version 1); the SQLite export in [`doc/sqlite-format.md`](../../../doc/sqlite-format.md).

```ts
import { loadGrappleMap, displayName, playbackFrames, searchNodes, parseTagQuery } from "@grapplemap/data";

const db = await loadGrappleMap("https://bjj.drewjelani.com/grapplemap/grapplemap.json");
const frames = playbackFrames(db, { kind: "transition", transition: 217 });
const sideControl = searchNodes(db, { tags: parseTagQuery("side_control,-top_kneeling") });
displayName(db.nodes[0]); // "side ctrl w/ near open elbow and crossface"
```

## API

### Types (`types.ts`)

`Vec3`, `PlayerPose` (= `Vec3[]`, 23 joints), `Pose` (= `[PlayerPose, PlayerPose]`, red then
blue), `Reorientation`, `Endpoint`, `Step`, `GrappleMapNode`, `GrappleMapTransition`,
`GrappleMapJson`, `GrappleMapDb` (= `GrappleMapJson`), `JointName`.
Constants: `JOINT_NAMES`, `JOINT_COUNT` (23), `Joint` (name → index, e.g. `Joint.Head === 22`).

### Loading (`load.ts`)

- `parseGrappleMap(value: unknown): GrappleMapDb` — validates `format`/`format_version` (1) and
  the structure of every node/transition; throws `GrappleMapFormatError` with a JSON path.
- `loadGrappleMap(url: string | URL, options?: { fetch?, signal? }): Promise<GrappleMapDb>`
- `getNode(db, id): GrappleMapNode`, `getTransition(db, id): GrappleMapTransition` (throw `RangeError`)
- `SUPPORTED_FORMAT_VERSION`

### GrappleMap.txt decoder (`decode.ts`, port of `src/persistence.cpp`)

- `decodePose(text: string, start = 0): Pose` / `encodePose(pose): string`
- `readSequences(text): RawSequence[]` — `{ description, poses, line_nr, detailed, bidirectional }`
- `parseDatabaseText(text): { positions: RawSequence[]; transitions: RawSequence[] }`
- `encodeDatabaseText(seqs): string` (re-encodes GrappleMap.txt byte for byte)
- `wordsInDescription(lines, "tags:" | "properties:"): string[]`, `byteOrder`, `ENCODED_POSE_SIZE`

Decoded coordinates are computed from integer millimetres, so they are `===` to the numbers in
grapplemap.json (tested for every pose of every named node and transition).

### Pose math (`pose.ts`)

- `reorient(pose, r): Pose` — rotate about +y and translate, then mirror, then swap players
- `inverseReorientation(r)`, `composeReorientations(a, b)` (a then b), `IDENTITY_REORIENTATION`
- `mirrorPose(pose)`, `swapPlayers(pose)`, `swapLimbs(player)`, `rotateY(v, angle)`
- `lerpPose(a, b, t)`, `distanceSq(a, b)`, `maxJointDistanceSq(a, b)`,
  `posesMatch(a, b, tolerance = ENDPOINT_TOLERANCE)`, `ENDPOINT_TOLERANCE` (0.0016 m²)
- `poseCenter(pose)`, `centerPoses(poses)`, `poseHeadHeight(pose)` (≥ 0.8)
- `canonicalReorientation(pose, { mirror = true })`, `orientCanonically(pose, opts)` — the
  orientation of the position pages / thumbnails (blue's Core in +z of red's, centred)

### Graph (`graph.ts`)

- `stepFrom(db, step): Endpoint`, `stepTo(db, step): Endpoint`, `stepFrames(db, step): Pose[]`
- `neighbours(db, node): { node, step, direction: "in" | "out" }[]`, `neighbourNodes(db, node): number[]`
- `shortestPath(db, from, to): Step[] | null` (BFS over `outgoing`, fewest transitions)
- `grow(db, start, pred): number[]` (explorer's region growing)
- `isConnectedPath(db, steps)`, `parseSteps("12,-34")`, `formatSteps(steps)` (composer URLs)
- `followSteps(db, steps, { mirror?, center = true }): Pose[]` — one seamless keyframe sequence
- `randomPath(db, minFrames = 64, random?)` — a random connected drill (composer's random drill)
- `explorerSubgraph(db, selected, { expand = true })` — `{ nodes, edges }`: the selection, plus
  (with `expand`) its neighbours, and every transition between them (explorer graph)

### Playback (`playback.ts`)

- `playbackFrames(db, target, { mirror?, densify = true }): Pose[]` where `target` is
  `{ kind: "position", node }`, `{ kind: "transition", transition, reverse? }` or
  `{ kind: "steps", steps }`. Oriented canonically and centred, like the transition videos.
- `samplePlayback(keyframes, ms, { loop = true, timing? }): Pose`, `playbackDuration(count)`,
  `playbackProgress(count, ms)`, `smoothingFactor(dtMs)`, `doubleFrames(frames)`, `PLAYBACK_TIMING`

Legacy timing (`src/composer.js`): non-detailed transitions get midpoints inserted, then 100 ms
per keyframe (so ~200 ms per stored keyframe, 100 ms for detailed ones), 500 ms hold at the
start, 600 ms at the end, and the drawn pose eases 20% per 60 Hz frame toward the ideal pose.

### Views and cameras (`views.ts`)

- `View = { heading: 0 | 1 | 2 | 3; mirror: boolean }` (N, E, S, W), `ViewCode` (`"n"`…`"W"`)
- `DEFAULT_VIEW` (`e`), `ALL_VIEWS`, `viewCode(v)`, `parseViewCode(s)`
- `rotateViewLeft/Right(v)`, `mirrorViewX(v)` (⇄), `mirrorViewY(v)` (⇅), `applyViewToPose(pose, v)`
- `viewCamera(v, headHeight): { position, target, fov, near, far }` (src/images.cpp framing),
  `framesHeadHeight(frames)`, `VIEW_CAMERA`, `ORBIT_LIMITS`

Coordinates are used as-is in a right-handed y-up world, like the C++ renderer and thumbnails.
The legacy Babylon pages are left-handed and therefore show everything mirrored.

### Figure (`figure.ts`)

`FIGURE_SEGMENTS` (`{ from, to, length, midRadius, visible }[]`), `JOINT_RADII`,
`PLAYER_COLORS` (sRGB, red and blue), `MAT_GRID`, `BACKGROUND_COLOR`.

### Queries and names (`query.ts`)

- `nodeHasTag(node, tag)`, `transitionHasTag(db, t, tag)` — a transition has a tag if it has it
  itself **or both endpoint nodes have it** (search page semantics), `effectiveTransitionTags(db, t)`
- `SearchQuery = { tags?: TagCondition[]; substrings?: string[] }`, `TagCondition = { tag, include }`
- `nodeMatches(node, q)`, `transitionMatches(db, t, q)`, `searchNodes(db, q): number[]`,
  `searchTransitions(db, q): number[]`, `tagRefinements(db, q, results?)` (tag counts that split
  the results), `parseTagQuery("a,-b")`, `formatTagQuery(tags)`, `parseSubstrings(input)`
- `nameLines(name)` (split on `\n` markers), `displayName(item, separator = " ")`
  (`p<id>` for unnamed nodes), `descriptionNotes(item)`, `references(item)` (`ref:` lines)

## Tests

`npm test` (from `web/`) runs Vitest. Parity tests need `grapplemap.json`: set `GM_JSON` or
put it at `<repo>/out/grapplemap.json` (CI builds it with the Docker `site` target). Without it
those tests are skipped locally (and fail in CI).
