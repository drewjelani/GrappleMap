# @grapplemap/data

Typed access to GrappleMap's data: the export (format v2) types and loader with lazily loaded
frames, a decoder for the raw `GrappleMap.txt` format and a port of the C++ graph builder, pose
math (reorientation, mirroring, interpolation), legacy playback timing, view/camera presets,
figure geometry, graph helpers and the search page's tag queries. Pure TypeScript, no runtime
dependencies, no DOM needed (`loadGrappleMap` uses `fetch`).

The export format is specified in [`doc/json-format.md`](../../../doc/json-format.md) (format
version 2, stable ids); the SQLite export in [`doc/sqlite-format.md`](../../../doc/sqlite-format.md).

```ts
import { loadGrappleMap, displayName, loadPlaybackFrames, searchPositions, parseTagQuery } from "@grapplemap/data";

const db = await loadGrappleMap("https://bjj.drewjelani.com/grapplemap/data/v2/index.json"); // index only
const frames = await loadPlaybackFrames(db, { kind: "transition", transition: "t_gkzz64yz" }); // fetches its frames
const sideControl = searchPositions(db, { tags: parseTagQuery("side_control,-top_kneeling") });
displayName(db.position("p_kmxsd9z9")!); // "side ctrl w/ near open elbow and crossface"
db.legacyPosition(0)?.id; // "p_kmxsd9z9" (old index-based ids and URLs)
```

## API

Everything is addressed by stable ids (`PositionId` = `"p_…"`, `TransitionId` = `"t_…"`).

### Types (`types.ts`)

`Vec3`, `PlayerPose` (= `Vec3[]`, 23 joints), `Pose` (= `[PlayerPose, PlayerPose]`, red then
blue), `Reorientation`, `PositionId`, `TransitionId`, `Endpoint` (`{ position, reorientation }`),
`Step` (`{ transition, reverse }`), `Reference`, the file types `GrappleMapIndexJson`,
`PositionJson`, `TransitionJson`, `FramesFileJson`, and the in-memory `Position` (pose decoded,
plus its `index` in `db.positions`), `Transition` (plus `index`) and `GrappleMapDb`:

```ts
interface GrappleMapDb {
  // from index.json: db_md5, revision, legacy_db_md5, tags, positions, transitions
  position(id: PositionId): Position | undefined;
  transition(id: TransitionId): Transition | undefined;
  legacyPosition(index: number): Position | undefined; // old index-based ids and URLs
  legacyTransition(index: number): Transition | undefined;
  frames(id: TransitionId): Promise<Pose[]>; // fetched once, cached (concurrent calls share it)
  loadedFrames(id: TransitionId): Pose[] | undefined; // without fetching
}
```

Constants: `JOINT_NAMES`, `JOINT_COUNT` (23), `Joint` (name → index, e.g. `Joint.Head === 22`).

### Loading (`load.ts`)

- `loadGrappleMap(indexUrl, options?: { fetch?, signal? }): Promise<GrappleMapDb>` — fetches and
  validates `index.json` only; frames files are fetched on demand, relative to `indexUrl`.
- `ensureFrames(db, ids)`, `requireFrames(db, id)` (throws `FramesNotLoadedError` if not loaded)
- `parseGrappleMapIndex(value)` (validates format, version, ids and every reference; throws
  `GrappleMapFormatError` with a JSON path), `parseFramesFile(value, transition)`,
  `createDb(index, loadFrames, { preloaded? })` (e.g. in Node with the frames bundle),
  `framesUrl(indexUrl, framesPath, transition)`
- `getPosition(db, id)`, `getTransition(db, id)` (throw `RangeError`), `isPositionId(s)`,
  `isTransitionId(s)`, `SUPPORTED_FORMAT_VERSION` (2), `ENCODED_POSE_LENGTH` (276)

### GrappleMap.txt (`decode.ts`, port of `src/persistence.cpp`; `build.ts`, port of `src/graph.cpp`)

- `decodePose(text, start = 0): Pose` / `encodePose(pose)` (4 indented lines) /
  `encodeCompactPose(pose)` (the export's 276 characters)
- `readSequences(text): RawSequence[]` — `{ description, poses, line_nr, detailed, bidirectional }`
- `parseDatabaseText(text)`, `encodeDatabaseText(seqs)` (re-encodes GrappleMap.txt byte for byte)
- `buildGraph(text): GraphData` — the graph the C++ loader builds: named positions, unnamed
  positions created by unmatched transition endpoints, endpoints with reorientations, steps
  (index-based; identical to grapplemap-tojson, see the parity test). Used by the export.
- `normalizeDescription(lines)` → `{ name, name_lines, tags, properties, references, notes }`,
  `parseReference(line)`, `wordsInDescription(lines, "tags:" | "properties:")`, `byteOrder`

Decoded coordinates are computed from integer millimetres, so they are exact multiples of 0.001.

### Pose math (`pose.ts`)

- `reorient(pose, r): Pose` — rotate about +y and translate, then mirror, then swap players
- `inverseReorientation(r)`, `composeReorientations(a, b)` (a then b), `IDENTITY_REORIENTATION`
- `mirrorPose(pose)`, `swapPlayers(pose)`, `swapLimbs(player)`, `rotateY(v, angle)`
- `lerpPose(a, b, t)`, `distanceSq(a, b)`, `maxJointDistanceSq(a, b)`,
  `posesMatch(a, b, tolerance = ENDPOINT_TOLERANCE)`, `ENDPOINT_TOLERANCE` (0.0016 m²)
- `isReoriented(a, b, tolerance?)` — the reorientation `r` with `reorient(a, r) ≈ b`, or null
  (port of `is_reoriented`, the loader's endpoint matching); `reorientedDistanceSq(a, b)`
- `poseCenter(pose)`, `centerPoses(poses)`, `poseHeadHeight(pose)` (≥ 0.8)
- `canonicalReorientation(pose, { mirror = true })`, `orientCanonically(pose, opts)` — the
  orientation of the position pages / thumbnails (blue's Core in +z of red's, centred)

### Graph (`graph.ts`)

- `stepFrom(db, step): Endpoint`, `stepTo(db, step): Endpoint`, `stepFrames(db, step): Pose[]`
  (frames must be loaded)
- `neighbours(db, position): { position, step, direction: "in" | "out" }[]`,
  `neighbourPositions(db, position): PositionId[]`
- `shortestPath(db, from, to): Step[] | null` (BFS over `outgoing`, fewest transitions)
- `grow(db, start, pred): PositionId[]` (explorer's region growing)
- `isConnectedPath(db, steps)`, `stepTransitions(steps)`
- Composer URLs: `parseSteps("t_…,-t_…")`, `formatSteps(steps)`; legacy `parseLegacySteps("12,-34")`
  → `{ index, reverse }[] | null`, `resolveLegacySteps(db, legacy)` (through `legacy_index`)
- `followSteps(db, steps, { mirror?, center = true }): Pose[]` — one seamless keyframe sequence
  (frames must be loaded)
- `randomPath(db, minFrames = 64, random?)` — a random connected drill (needs no frames)
- `explorerSubgraph(db, selected, { expand = true })` — `{ nodes, edges }`: the selection, plus
  (with `expand`) its neighbours, and every transition between them (explorer graph)

### Playback (`playback.ts`)

- `playbackFrames(db, target, { mirror?, densify = true }): Pose[]` where `target` is
  `{ kind: "position", position }`, `{ kind: "transition", transition, reverse? }` or
  `{ kind: "steps", steps }`. Oriented canonically and centred, like the transition videos.
  Needs the frames loaded: `loadPlaybackFrames(db, target, opts)` loads them first;
  `targetTransitions(target)` lists them.
- `playbackPreview(db, target, { mirror? }): Pose | null` — a still of the target's first pose
  without any frames (the start position with the endpoint's reorientation), for showing
  something while frames load
- `samplePlayback(keyframes, ms, { loop = true, timing? }): Pose`, `playbackDuration(count)`,
  `playbackProgress(count, ms)`, `smoothingFactor(dtMs)`, `doubleFrames(frames)`, `PLAYBACK_TIMING`
- `stepKeyframeStarts(db, steps): { starts, count }` (where each step of a sequence starts in its
  `playbackFrames`) and `keyframeTime(index)` (the inverse of `playbackProgress`): highlight and
  seek to the current step of a drill

Legacy timing (`src/composer.js`): non-detailed transitions get midpoints inserted, then 100 ms
per keyframe (so ~200 ms per stored keyframe, 100 ms for detailed ones), 500 ms hold at the
start, 600 ms at the end, and the drawn pose eases 20% per 60 Hz frame toward the ideal pose.

### Views and cameras (`views.ts`)

- `View = { heading: 0 | 1 | 2 | 3; mirror: boolean }` (N, E, S, W), `ViewCode` (`"n"`…`"W"`)
- `DEFAULT_VIEW` (`e`), `ALL_VIEWS`, `viewCode(v)`, `parseViewCode(s)`
- `rotateViewLeft/Right(v)`, `mirrorViewX(v)` (⇄), `mirrorViewY(v)` (⇅), `applyViewToPose(pose, v)`
- `viewCamera(v, headHeight): { position, target, fov, near, far }` (src/images.cpp framing),
  `framesHeadHeight(frames)`, `VIEW_CAMERA`, `ORBIT_LIMITS`
- `nearestHeading(pose, player)` — the heading that puts that player (0 red, 1 blue) nearest the
  viewer ("I'm playing Top/Bottom")

Coordinates are used as-is in a right-handed y-up world, like the C++ renderer and thumbnails.
The legacy Babylon pages are left-handed and therefore show everything mirrored.

### Figure (`figure.ts`)

`FIGURE_SEGMENTS` (`{ from, to, length, midRadius, visible }[]`), `JOINT_RADII`,
`PLAYER_COLORS` (sRGB, red and blue), `MAT_GRID`, `BACKGROUND_COLOR`.

### Queries and names (`query.ts`)

- `positionHasTag(position, tag)`, `transitionHasTag(db, t, tag)` — a transition has a tag if it
  has it itself **or both endpoint positions have it** (search page semantics),
  `effectiveTransitionTags(db, t)`
- `SearchQuery = { tags?: TagCondition[]; substrings?: string[] }`, `TagCondition = { tag, include }`
- `positionMatches(p, q)`, `transitionMatches(db, t, q)`, `searchPositions(db, q): PositionId[]`,
  `searchTransitions(db, q): TransitionId[]`, `tagRefinements(db, q, results?)` (tag counts that
  split the results), `searchText(item)` (what substrings match: name, tags, properties,
  references, notes), `parseTagQuery("a,-b")`, `formatTagQuery(tags)`, `parseSubstrings(input)`
- `displayName(item, separator = " ")` — the name lines joined (the id for unnamed positions)

### Ranked search (`search.ts`)

- `rankedSearch(db, { text?, tags?, details?, withDetails? }): { positions, transitions }` — the search box: every query
  word (stopwords such as "from", "the", "to" dropped: `queryWords`, `STOPWORDS`) must match the
  name, the (effective) tags or, last, the other text; ranked name word > name prefix > inside the
  name > tag > typo > other text (`MATCH_SCORE`), whole phrase in the name first, shorter names
  on ties. Words that start no name or tag word may be 1 edit off (5–7 letters) or 2 (8+):
  "triangel" finds triangles (`editDistance`, `typoAllowance`). With `details` (a `DetailsDb`),
  detail labels' text counts like a tag ("gable grip", "hooks in"); `withDetails` keeps only
  labelled items
- `suggestCorrection(db, text, details?)` — "Did you mean" ("triangel" → "triangle"), or null
  (words of detail labels are left alone)
- `searchNamedPositions(db, text, limit = 8)` — named positions, best first (pickers)

### Detail labels (`details.ts`, `detailVocab.ts`, `detailText.ts`, `posecodes.ts`, `detailChecks.ts`, `hands.ts`)

Grips, hooks, head placement and other details the 23 joints can't show, as sourced labels by
stable id ([doc/details-format.md](../../../doc/details-format.md)).

- Vocabularies (`detailVocab.ts`, closed enums with UI words and search terms): `BODY_REGIONS`,
  `SIDES`, `GI_TARGETS`, `RELATIONS`, `GRIP_TYPES`, `HAND_SHAPES`, `MODIFIERS`, `SOURCE_KINDS`
- `parseDetailsFile(value)` (validates; throws `DetailsFormatError` with a JSON path),
  `checkDetailsAgainstDb(file, db)` (unknown ids, frames out of range), `createDetails(file)` →
  `DetailsDb` (`.position(id)`, `.transition(id)`, `.positionIds`, `.transitionIds`, `.size`),
  `EMPTY_DETAILS`, `loadDetails(url, db)` (fetch + validate; drops ids the db lacks)
- `resolveDetails(db, details, target, { mirror })` → `ResolvedDetail[]`: labels on what a player
  shows (players swapped, sides mirrored, keyframes reversed/densified, plain-language `text`);
  `playbackOrientation`, `storedPlayerOfRole`, `describeDetail(label, role?)`, `sourceWords`,
  `detailSearchText`
- Posecodes (`posecodes.ts`): `regionGeometry`, `giGeometry`, `contactBetween`, `contactWithMat`,
  `lateralSide`, `mediolateral`, `headHeight`, `faceDirection`, `bodyAxes`, `POSECODE_THRESHOLDS`
- `checkDetail(label, poses, actor)`, `checkDetails(db, details)` (contradictions),
  `labelPoses`, `proposeDetails(pose, roles)` (candidates, never auto-accepted),
  `detailOverlay(pose, resolved, progress, highlight)` (what a renderer draws), `detailActive`
- Hands (`hands.ts`): `palmFrame(player, side, palmToward?)`, `handCapsules(player, side, shape,
  palmToward?)` (15 capsules: 4 fingers + thumb), `HAND_SHAPE_ANGLES`, `HAND_CAPSULE_COUNT`

## Tests

`npm test` (from `web/`) runs Vitest. The tests build the v2 database in memory from the repo's
`GrappleMap.txt` and `data/` (no C++ needed). The parity tests against the C++ exporter need
`grapplemap.json` v1 from `grapplemap-tojson`: it is in the editor bundle (see
[doc/dev.md](../../../doc/dev.md)) at `<repo>/out/editor-bundle/tojson/grapplemap.json`, the default
path (or set `GM_JSON`); without it they are skipped. CI always runs them.
