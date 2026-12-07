# GrappleMap export, format v2

The export is GrappleMap's machine-readable product: the import contract for apps (bjj-graph)
and what the web app (`web/app`) loads. It is made from `GrappleMap.txt` by TypeScript, with no
C++ involved, and every position and transition in it has a **permanent stable id**.

```bash
cd web && npm ci
npm run export                                    # → <repo>/out/v2/ (node scripts/export.ts --out <dir>)
npm run ids                                       # after GrappleMap.txt changes: carry the ids over
npm run build:sqlite -- --out grapplemap.sqlite   # the same data as SQLite (doc/sqlite-format.md)
```

The app build writes the export to `web/app/public/data/v2/` (`npm run data -w @grapplemap/app`),
so the site serves it at **https://bjj.drewjelani.com/grapplemap/data/v2/** (`index.json`,
`manifest.json`, `frames-all.json`, `frames/…`, `details.json`). Like `GrappleMap.txt`, the data is
public domain.

## Files

| File | What | Size (current database) |
|---|---|---|
| `index.json` | Everything except the transitions' keyframes: positions (with their pose), transitions (with endpoints), tags, metadata | 1.5 MiB; 331 KiB gzip, 263 KiB brotli |
| `frames/<id>.<hash>.json` | One transition's keyframes, loaded on demand | 1485 files, 1.5 KiB on average (2.2 MiB total) |
| `frames-all.json` | All keyframes in one file, for bulk importers | 2.1 MiB; 1.4 MiB gzip |
| `manifest.json` | Format version, db_md5, revision, counts, sizes and SHA-256 of the other files | < 1 KiB |
| `details.json` | Detail labels (grips, hooks, head placement) by position/transition id, pose-checked: its own format, [details-format.md](details-format.md) | 48 KiB |

A client loads `index.json` first. That is enough for search, position pages, graphs and still
pictures of every position and of every transition's start. It then fetches a transition's
frames file when it plays it. Frames file names contain a content hash, so a given URL never
changes and can be cached forever; `index.json` and `manifest.json` keep their names and change
with the data. (The site's app itself loads copies named `index.<hash>.json` and
`details.<hash>.json`, hash = the first 8 hex digits of the file's `sha256` in `manifest.json`,
which it caches forever. They are not part of the export; use the stable names.)

Why one file per transition, base62-encoded: a page plays a handful of transitions at a time,
scattered over the database, so chunks would mostly download frames nobody asked for, while a
per-transition file costs 1.5 KiB. Base62 (the database's own encoding, see "Encoded poses") is
276 characters per pose: all frames are 2.1 MiB raw and 1.4 MiB gzipped encoded, against
7.0 MiB and 1.9 MiB as JSON numbers, and the decoder is a few lines.

## Versioning

`format_version` is an integer, currently **2** in every file. It is bumped on any change that
could break a reader: a field removed, renamed or retyped, or a change of meaning. New fields can
be added without a bump, so readers should ignore keys they don't know.

Version 1 was `grapplemap.json` from the C++ `grapplemap-tojson` (index-based ids, one 9 MB
file); see "Changes from version 1".

## Stable ids

Every position and transition has an id that never changes and is never reused:

- **Positions**: `p_` + 8 characters, e.g. `p_kmxsd9z9`. **Transitions**: `t_` + 8, e.g. `t_gkzz64yz`.
- The 8 characters are lowercase Crockford base32 (`0-9a-z` without `i l o u`): URL-safe, 40 bits.
- Opaque: don't parse them. They were minted from a SHA-256 of the entity's pose or keyframes at
  minting time, so minting is deterministic, but an id says nothing about the current content.
- Unnamed positions have ids too, and they are as permanent as named ones.

The ids are **committed** in the repository and only ever carried forward:

- `data/ids.json`: the current id of every position and transition, in export order, with a
  fingerprint of each (name, pose, frames hash, endpoints, middle keyframe), plus the retired
  ids. The export refuses to run if it doesn't match `GrappleMap.txt` (`db_md5` and fingerprints).
- `npm run ids` (`web/scripts/ids.ts`): after an edit of `GrappleMap.txt`, matches the new graph
  to `data/ids.json`, rewrites it, and prints a change report (kept, kept with changes, new,
  retired). On an unchanged database it is a no-op; `npm run ids:check` exits 1 if the file would
  change. Matching runs in passes, best match first:
  - positions: same name and the same pose up to reorientation (within the database's 4 cm
    tolerance); same name (pose edited); identical pose (renamed, or named ↔ unnamed); the same
    pose up to reorientation; a pose within 10 cm per joint (unnamed positions whose transition
    endpoint was edited);
  - transitions, with endpoints compared by id after the positions are matched: identical
    keyframes (renamed, retagged); same endpoints and name (frames edited); same endpoints and a
    similar middle keyframe; same name, one endpoint the same and a similar middle keyframe;
  - unmatched old ids are **retired**: kept in `data/ids.json` and never minted again. Unmatched
    new entities get freshly minted ids.
- `data/legacy-index.json`: the **frozen alias table** for old index-based references. It maps
  the file-order indices of the database the v1 export and the old URLs referred to (`db_md5`
  `3c80cea0db82c11ef50f7f194efc1101`) to stable ids, and it is never regenerated. In the export
  it appears as each entity's `legacy_index` (and the top-level `legacy_db_md5`).

Old URL forms and how they resolve: `position/123` and `res/p123e.html` → the position with
`legacy_index` 123; composer `?12,-34` → transition 12, then transition 34 reversed (the sign is
the step's direction, not part of the index); composer `?p123` → start position 123; explorer
`?600,601` → positions 600 and 601. The app redirects all of them to the id form (replacing the
history entry), e.g. `composer/?t_gkzz64yz,-t_xa8f2d9k`.

## `index.json`

```ts
interface GrappleMapIndex {
  format: "grapplemap-index";
  format_version: 2;
  db_md5: string;               // lowercase hex MD5 of the GrappleMap.txt bytes this was made from
  revision: string | null;      // git commit of the GrappleMap repository, if known
  legacy_db_md5: string | null; // the database `legacy_index` values refer to (see above)
  joints: JointName[];          // the 23 joint names, in pose order (see "Poses")
  tags: string[];               // every tag used by any position or transition; sorted, no duplicates
  frames: { path: string };     // "frames/{id}.{hash}.json": a transition's frames file, relative
                                // to index.json ({id} = transition id, {hash} = its frames_hash)
  positions: Position[];        // named positions in file order, then unnamed ones
  transitions: Transition[];    // file order
}
```

All arrays of words (`tags`, `properties`) are sorted in byte order with duplicates removed.
Strings are UTF-8. The order of `positions` and `transitions` follows the database and can change
between revisions: refer to things by id.

### Positions

```ts
interface Position {
  id: string;                  // "p_…"
  legacy_index: number | null; // index in the legacy alias table; null if added since
  name: string | null;         // display name (name_lines joined with spaces); null = unnamed
  name_lines: string[];        // display lines of the name ([] for unnamed positions)
  tags: string[];
  properties: string[];        // rare for positions
  references: Reference[];
  notes: string[];
  line_nr: number | null;      // see "Line numbers"; null for unnamed positions
  incoming: Step[];            // ways into this position (see "Steps")
  outgoing: Step[];            // ways out of it
  pose: string;                // encoded pose (see "Encoded poses")
}
```

There are two kinds of position:

- **Named positions** are the positions written in the database (a description followed by
  exactly one pose). They come first, in file order.
- **Unnamed positions** are created while loading: a transition's first or last frame that
  doesn't match any existing position (up to reorientation, see below) becomes a new position
  with no name, tags or line number. Its `pose` is the frame that created it. They come after the
  named ones. In the current database 601 positions are named and 124 unnamed (725 in all).

### Transitions

```ts
interface Transition {
  id: string;                  // "t_…"
  legacy_index: number | null;
  name: string;                // display name; "..." marks an unnamed intermediate step (136 of them)
  name_lines: string[];
  tags: string[];              // the transition's own tags: words (see the note below)
  properties: string[];        // every properties: word, e.g. "top", "bottom", "detailed"
  references: Reference[];
  notes: string[];
  line_nr: number;
  detailed: boolean;           // properties include "detailed": dense keyframes, played faster
  bidirectional: boolean;      // properties include "bidirectional": can also be played backwards
  top: boolean;                // properties include "top": a move by the top player
  bottom: boolean;             // properties include "bottom": a move by the bottom player
  from: Endpoint;              // the position frames[0] is
  to: Endpoint;                // the position the last frame is
  frame_count: number;         // at least 2
  frames_hash: string;         // 8 hex digits, a content hash of the keyframes (in the file name)
}

interface Endpoint {
  position: string;            // position id
  reorientation: Reorientation;
}

interface Reorientation {
  mirror: boolean;
  swap_players: boolean;
  angle: number;                    // radians, rotation about the +y axis, rounded to 6 decimals
  offset: [number, number, number]; // metres, translation after the rotation, rounded to 6 decimals
}
```

`tags` holds only the transition's own `tags:` lines. The search page also treats a transition
as having tag *T* when both of its endpoint positions have *T* (`is_tagged` in
`src/metadata.hpp`, `transitionHasTag` in `@grapplemap/data`). That is a query rule, and it is not
baked into the export (the SQLite export has both, see `transition_tags.own`).

`from.position` and `to.position` can be the same position: one transition goes from a position
back to a mirrored and player-swapped copy of it.

### Steps (`incoming` / `outgoing`)

```ts
interface Step { transition: string; reverse: boolean; }   // transition id
```

These are the ways to traverse the graph through a position, derived from the transitions:

- each transition *t* is in `outgoing` of `t.from.position` and in `incoming` of `t.to.position`
  as `{transition: t.id, reverse: false}`;
- if *t* is `bidirectional`, it is also in `outgoing` of `t.to.position` and in `incoming` of
  `t.from.position` as `{transition: t.id, reverse: true}` (played backwards, from the last frame
  to the first).

The order follows `transitions`, with the non-reversed entry before the reversed one.

### Names, references and notes

Each entity's description lines in `GrappleMap.txt` are split into fields:

- Line 0 is the **name**. The database writes deliberate line breaks inside names as a literal
  backslash + `n`. `name_lines` are the parts (trimmed, empty ones dropped), and `name` is them
  joined with spaces: `["side ctrl w/", "near open elbow", "and crossface"]` and
  `"side ctrl w/ near open elbow and crossface"`. No `\n` markers remain anywhere.
- `tags: a b c` lines become `tags`, and `properties: x y` lines become `properties` (and the
  booleans).
- `ref: <source> @ <locator>` lines cite instructional material, and a few lines are bare links.
  Both become `references`:

  ```ts
  interface Reference {
    text: string;           // the reference as written, without "ref:"
    source: string;         // the part before the first " @ " (or all of it)
    locator: string | null; // the part after it: a timestamp ("58:51") or a page ("p48"), or null
    url: string | null;     // the first http(s) URL in the line, or null
  }
  ```

  For example, `ref: Eddie Bravo "Mastering the System" Episode 67 @ 58:51` gives
  `{ source: 'Eddie Bravo "Mastering the System" Episode 67', locator: "58:51", … }`.
- Every other non-blank line is kept verbatim in `notes` (free text, `todo:` and `note:` lines).

## Encoded poses

`index.json` positions and the frames files store each pose as **276 base62 characters**: the
database's own encoding without the line breaks. The alphabet is `a-z` (0-25), `A-Z` (26-51),
`0-9` (52-61). Every coordinate is 2 digits, `value = (62 * d0 + d1) / 1000`, and coordinates come
in the order player 0 joints 0..22, then player 1 joints 0..22, each as `x, y, z`. Subtract 2
from `x` and `z` (not `y`). For example, the first position's pose starts `Q2aAwQ`: `Q2` =
42 * 62 + 54 = 2658 gives x = 0.658, `aA` = 26 gives y = 0.026, and `wQ` = 1406 gives z = -0.594
(player 0's left toe). `decodePose` and `encodeCompactPose` in `@grapplemap/data` implement it.
`GrappleMap.txt` has the same digits as 4 lines of 69, each indented by 4 spaces.

## Poses

```ts
type Vec3 = [x: number, y: number, z: number];
type Pose = [player0: Vec3[], player1: Vec3[]];   // each player: 23 joints, in `joints` order
```

A decoded pose is `pose[player][joint] = [x, y, z]`.

- **Players**: index 0 is the red player and index 1 the blue player (`playerDefs` in
  `src/positions.cpp`). By convention, in every position player 0 (red) is the **top** player
  and player 1 (blue) the **bottom** player: the role tags (`top_kneeling`, `bottom_supine`, …)
  and the transitions' `top`/`bottom` properties refer to them that way. A transition whose
  endpoints differ in `swap_players` (sweeps, reversals) exchanges the roles: whoever starts on
  top ends at the bottom of the destination. `@grapplemap/data` `roles.ts` (`stepPerformer`,
  `stepSwapsRoles`, `redRoles`) implements this.
- **Joints** (`joints`, the same order as the `Joint` enum in `src/players.hpp`):
  `LeftToe, RightToe, LeftHeel, RightHeel, LeftAnkle, RightAnkle, LeftKnee, RightKnee,
  LeftHip, RightHip, LeftShoulder, RightShoulder, LeftElbow, RightElbow, LeftWrist,
  RightWrist, LeftHand, RightHand, LeftFingers, RightFingers, Core, Neck, Head`.
  Left/right pairs are adjacent (indices 2k and 2k+1 for k = 0..9). `Core`, `Neck` and `Head`
  (20, 21, 22) are unpaired.
- **Units**: metres, exact multiples of 0.001 (the database stores integer millimetres).
- **Axes**: `y` is up (height above the mat), in [0, 4). `x` and `z` span the mat, in [-2, 2).
  Renderers apply their own camera and handedness.

## Reorientation: what it means and how to apply it

Positions in GrappleMap are equal *up to reorientation*. The same position can occur rotated
about the vertical axis, moved across the mat, mirrored left/right, or with the two players'
roles swapped. A position stores one pose, and every transition endpoint says how to turn that
pose into the transition's actual first or last frame:

```
frames[0]                 ≈ reorient(position(from.position).pose, from.reorientation)
frames[frames.length - 1] ≈ reorient(position(to.position).pose,   to.reorientation)
```

`reorient(pose, r)` applies these steps **in this order** (`PositionReorientation::operator()` in
`src/positions.hpp`, `reorient` in `@grapplemap/data`):

1. **Rotate and translate** every joint `[x, y, z]` of both players:
   ```
   x' =  cos(angle) * x + sin(angle) * z + offset[0]
   y' =  y                               + offset[1]
   z' = -sin(angle) * x + cos(angle) * z + offset[2]
   ```
2. **If `mirror`**: negate x of every joint, **and** swap each player's left/right joints (the 10
   adjacent pairs). Without the swap, a mirrored player would have their left limbs on their
   right side.
3. **If `swap_players`**: swap the two players, `[p0, p1] -> [p1, p0]`.

"≈" means that each joint lands within 4 cm (squared distance ≤ 0.0016 m², the database's
`basicallySame` tolerance). In the current database the worst endpoint is 0.000278 m² (about
1.7 cm). The frames themselves are stored exactly. To play a sequence of transitions seamlessly,
compute each transition's frames in the coordinate frame of the previous one (compose the
reorientations, like `followSteps` in `@grapplemap/data`). Don't snap frames to position poses.

## Frames files

`frames/<id>.<hash>.json` (the path is `index.json` `frames.path`):

```ts
interface FramesFile {
  format: "grapplemap-frames";
  format_version: 2;
  transition: string;  // the transition id
  frames: string[];    // frame_count encoded poses, in playback order
}
```

Frames are keyframes, and players interpolate linearly between consecutive ones. `detailed`
transitions have denser keyframes, so players spend less time per keyframe on them.

`frames-all.json` has all of them: `{ format: "grapplemap-frames-bundle", format_version: 2,
db_md5, frames: { [transitionId]: string[] } }`.

## `manifest.json`

```ts
interface Manifest {
  format: "grapplemap-manifest";
  format_version: 2;
  db_md5: string;
  revision: string | null;
  legacy_db_md5: string | null;
  counts: { positions: number; unnamed_positions: number; transitions: number; frames: number; tags: number };
  index: { path: "index.json"; bytes: number; sha256: string };
  frames_bundle: { path: "frames-all.json"; bytes: number; sha256: string };
  frames_files: { path: string; count: number; bytes: number };  // path = index.json frames.path
  // details.json (details-format.md), when the export has detail labels:
  details?: { path: "details.json"; bytes: number; sha256: string; format_version: number;
              labels: number; positions: number; transitions: number };
}
```

An importer can poll `manifest.json` and re-import when `db_md5` changes. (`revision` changes on
every build of the repository, the data only when `db_md5` does.)

## Line numbers

`line_nr` is the **0-based index of the entity's first pose line** in `GrappleMap.txt`.
Equivalently, it is the 1-based line number of its last description line (a quirk of the C++
`readSeqs`, kept for compatibility with the legacy UI's "@ line N").

## Changes from version 1

Version 1 was `grapplemap.json`, written by the C++ `grapplemap-tojson` (`--db GrappleMap.txt
--output grapplemap.json`). It is no longer published or served; the editor bundle still carries
it as the parity-test fixture (`tojson/grapplemap.json`, see doc/dev.md) while the C++ is in the
repo.

- Ids: array indices (`nodes[i].id`, `transitions[i].id`) became stable string ids. Endpoints are
  `{ position: id }` (were `{ node: index }`), and steps reference transition ids. v1 index *i*
  is `legacy_index` *i* (same database, so every v1 entity is in v2).
- `nodes` became `positions`, and the one file became `index.json` plus lazily loaded frames
  files (and the bundle).
- Poses: JSON numbers became encoded strings (exactly the same values).
- `name` is display text (no `\n` markers) plus `name_lines`. `description` (the raw lines) is
  replaced by `tags`, `properties`, `references` and `notes`.
- New booleans `top` and `bottom`. `frames` became `frame_count` and `frames_hash`.
- Reorientation numbers are rounded to 6 decimals (they were full doubles with float noise).
- `format: "grapplemap"` became `"grapplemap-index"`, and `format_version` 1 became 2. New:
  `revision`, `legacy_db_md5`, `frames`.

## Guarantees checked by tests

`npm test` in `web/` (Vitest) checks that:

- the TypeScript graph builder (`buildGraph`, a port of the C++ loader) gives exactly the C++
  graph: the same positions in the same order (named and unnamed), every pose and frame exact,
  the same endpoints and steps, reorientations within 1e-12 (`packages/data/test/parity.test.ts`,
  against `grapplemap-tojson` output from the editor bundle; skipped when that file is absent,
  always run in CI);
- v2's `legacy_index` *i* is v1's entity *i*, with the same tags, properties and steps;
- every endpoint, with the rounded reorientations, satisfies the reorientation equation within
  the 4 cm tolerance;
- `data/ids.json` matches `GrappleMap.txt`, re-identification is idempotent, minting is
  deterministic, and ids survive synthetic edits (a position inserted at the top of the file,
  renames, deletions, nudged poses) (`web/scripts/ids.test.ts`);
- the loader validates every file it reads (`parseGrappleMapIndex`, `parseFramesFile`);
- `details.json` is valid, refers only to ids and keyframes of this database, and no label is
  contradicted by the poses; labels keep their pose-check verdict through swapping, mirroring and
  reversing (`packages/data/test/details.test.ts`, see [details-format.md](details-format.md)).

`tests/roundtrip.sh` (the Docker `test` stage of the editor build) still checks the C++ side: loading and re-saving
reproduces `GrappleMap.txt` byte for byte, and v1 agrees with an independent Python decoder.
