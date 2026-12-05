# GrappleMap JSON export (`grapplemap.json`)

`grapplemap-tojson` writes the whole graph as one JSON document. It is the canonical
machine-readable export: downstream code (the TypeScript `@grapplemap/data` package and
anything built on it) is typed from this document.

```bash
cmake --preset native && cmake --build --preset native --target grapplemap-tojson
build/native/grapplemap-tojson --db GrappleMap.txt --output grapplemap.json   # --output - (default) = stdout
build/native/grapplemap-tojson --db GrappleMap.txt --pretty                      # one node/transition per line
```

The Docker `site` build publishes it as `grapplemap.json` next to the web pages
(https://bjj.drewjelani.com/grapplemap/grapplemap.json). For the current database it is about
9 MB (725 nodes, 1485 transitions, 8323 poses).

Like `GrappleMap.txt`, the data is public domain.

## Versioning

`format_version` is an integer, currently **1**. It is bumped on any change that could break
a reader: a field removed, renamed or retyped, or a change of meaning. New fields can be added
without a bump, so readers should ignore keys they don't know.

## Top level

```ts
interface GrappleMapJson {
  format: "grapplemap";
  format_version: 1;
  db_md5: string;          // lowercase hex MD5 of the GrappleMap.txt bytes this was made from
  joints: JointName[];     // the 23 joint names, in pose order (see below)
  tags: string[];          // every tag used by any node or transition; sorted, no duplicates
  nodes: Node[];           // nodes[i].id === i
  transitions: Transition[]; // transitions[i].id === i
}
```

Strings are UTF-8 and are copied byte-for-byte from the database (JSON escaping only).
All arrays of strings that come from sets (`tags`, `properties`) are sorted in byte order
(C++ `std::set<std::string>`), with duplicates removed.

## Poses

```ts
type Vec3 = [x: number, y: number, z: number];
type Pose = [player0: Vec3[], player1: Vec3[]];   // each player: 23 joints, in `joints` order
```

A pose is `pose[player][joint] = [x, y, z]`.

- **Players**: index 0 is the red player and index 1 the blue player (`playerDefs` in
  `src/positions.cpp`; the legacy pages use the same colours).
- **Joints** (`joints`, same order as the `Joint` enum in `src/players.hpp`):
  `LeftToe, RightToe, LeftHeel, RightHeel, LeftAnkle, RightAnkle, LeftKnee, RightKnee,
  LeftHip, RightHip, LeftShoulder, RightShoulder, LeftElbow, RightElbow, LeftWrist,
  RightWrist, LeftHand, RightHand, LeftFingers, RightFingers, Core, Neck, Head`.
  Left/right pairs are adjacent (indices 2k and 2k+1 for k = 0..9); `Core`, `Neck`, `Head`
  (20, 21, 22) are unpaired.
- **Units**: metres.
- **Axes**: `y` is up (height above the mat); `x` and `z` span the mat. The database
  stores `x` and `z` in [-2, 2) and `y` in [0, 4). The JSON keeps the database's numbers as they
  are, and renderers apply their own camera/handedness (the legacy Babylon pages use them
  directly).
- **Precision**: the database stores every coordinate as an integer number of millimetres, so
  every pose coordinate in the JSON is a multiple of 0.001, printed with at most three decimals
  (`0.658`, `-0.594`, `0.02`, `0`). Parsing a coordinate and rounding `v * 1000` to an integer
  gives the stored value exactly.

### How poses are stored in GrappleMap.txt (for decoders)

A pose is 4 lines, each starting with 4 spaces, 69 base62 characters per line (276 total).
The alphabet is `a-z` (0-25), `A-Z` (26-51), `0-9` (52-61). Every coordinate is 2 digits,
`value = (62 * d0 + d1) / 1000`, and coordinates come in the order player 0 joints 0..22,
then player 1 joints 0..22, each as `x, y, z`. Subtract 2 from `x` and `z` (not `y`).
Whitespace between digits is ignored. For example, the first pose in the file starts
`Q2aAwQ`: `Q2` = 42 * 62 + 54 = 2658 gives x = 0.658, `aA` = 26 gives y = 0.026, and
`wQ` = 1406 gives z = -0.594 (player 0's left toe).

## Nodes (positions)

```ts
interface Node {
  id: number;                 // index into `nodes`
  name: string | null;        // description[0], or null for an unnamed node
  description: string[];      // the raw description lines, verbatim (see "Descriptions")
  tags: string[];             // words on this node's "tags:" lines
  properties: string[];       // words on this node's "properties:" lines (rare for nodes)
  line_nr: number | null;     // see "Line numbers"; null for unnamed nodes
  incoming: Step[];           // ways into this node (see "Steps")
  outgoing: Step[];           // ways out of this node
  pose: Pose;
}
```

There are two kinds of node:

- **Named nodes** are the positions written in the database (a description followed by exactly one
  pose). They come first, in file order: `nodes[0 .. named-1]`.
- **Unnamed nodes** are created while loading: a transition's first or last frame that doesn't match
  any existing node (up to reorientation, see below) becomes a new node with an empty
  `description`, `name: null`, no tags and `line_nr: null`. Their `pose` is the frame that created
  them. They come after all the named nodes. In the current database 601 nodes are named and
  124 unnamed. The legacy search page counts both (it shows "Positions (725)").

## Transitions

```ts
interface Transition {
  id: number;                 // index into `transitions`
  name: string;               // description[0] (transitions always have a description)
  description: string[];
  tags: string[];             // the transition's own "tags:" words (see note below)
  properties: string[];       // words on "properties:" lines, e.g. "top", "bottom", "detailed"
  detailed: boolean;          // === properties.includes("detailed")
  bidirectional: boolean;     // === properties.includes("bidirectional")
  line_nr: number;            // see "Line numbers"
  from: Endpoint;             // the node frames[0] is
  to: Endpoint;               // the node frames[frames.length - 1] is
  frames: Pose[];             // at least 2 keyframes, in playback order
}

interface Endpoint {
  node: number;               // index into `nodes`
  reorientation: Reorientation;
}

interface Reorientation {
  mirror: boolean;
  swap_players: boolean;
  angle: number;              // radians, rotation about the +y axis
  offset: Vec3;               // metres, translation applied after the rotation
}
```

`frames` are keyframes. The legacy players interpolate linearly between consecutive frames
(`interpolate_position` in `src/gm.js`). `detailed` transitions have denser keyframes, so players
spend less time per keyframe on them (`src/playback.cpp`, `src/paths.cpp`, `src/composer.js`).

`tags` holds only the transition's own `tags:` lines. The legacy search page also treats a
transition as having tag *T* when both its endpoint nodes have *T* (`is_tagged` in
`src/metadata.hpp`). That is a query rule, and it is not baked into the export.

`from.node` and `to.node` can be the same node: transition 1225 goes from node 506 back to a
reoriented (mirrored and swapped) copy of it.

### Reorientation: what it means and how to apply it

Positions in GrappleMap are equal *up to reorientation*. The same position can occur rotated about
the vertical axis, moved across the mat, mirrored left/right, or with the two players' roles
swapped. A node stores one canonical pose, and every transition endpoint says how to turn that
pose into the transition's actual first or last frame:

```
frames[0]                 ≈ reorient(nodes[from.node].pose, from.reorientation)
frames[frames.length - 1] ≈ reorient(nodes[to.node].pose,   to.reorientation)
```

`reorient(pose, r)` applies these steps **in this order** (`PositionReorientation::operator()` in
`src/positions.hpp`):

1. **Rotate and translate** every joint `[x, y, z]` of both players:
   ```
   x' =  cos(angle) * x + sin(angle) * z + offset[0]
   y' =  y                               + offset[1]
   z' = -sin(angle) * x + cos(angle) * z + offset[2]
   ```
2. **If `mirror`**: negate x of every joint (`x' = -x`), **and** swap each player's left/right
   joints (LeftToe <-> RightToe, ... LeftFingers <-> RightFingers, which are the 10 adjacent
   pairs). Without the swap, a mirrored player would have their left limbs on their right side.
3. **If `swap_players`**: swap the two players, `[p0, p1] -> [p1, p0]`.

"≈" means each joint lands within 4 cm (squared distance ≤ 0.0016 m², the database's
`basicallySame` tolerance). Endpoints are matched with that tolerance, and the frames themselves
are stored exactly. In the current database the worst endpoint mismatch is 0.000278 m²
(about 1.7 cm). To play a sequence of transitions seamlessly, compute each transition's frames
in the coordinate frame of the previous one (compose the reorientations), the way the composer
and `src/paths.cpp` do. Don't snap frames to node poses.

`angle` and `offset` are computed doubles, printed as the shortest decimal that round-trips to the
same double. They can carry float noise such as `9.4e-16` instead of `0`. `offset[1]` is 0 for
every endpoint in the current database, but readers should still apply it. For inverse and
composition, see `inverse`/`compose` in `src/positions.cpp` and `src/math.hpp`.

## Steps (`incoming` / `outgoing`)

```ts
interface Step { transition: number; reverse: boolean; }
```

These are the ways to traverse the graph through a node, derived from the transitions
(`Graph::compute_in_out` in `src/graph.cpp`):

- each transition *t* is in `nodes[t.from.node].outgoing` and `nodes[t.to.node].incoming` as
  `{transition: t.id, reverse: false}`;
- if *t* is `bidirectional`, it is also in `nodes[t.to.node].outgoing` and
  `nodes[t.from.node].incoming` as `{transition: t.id, reverse: true}` (played backwards, from the
  last frame to the first).

The order is by transition id, with the non-reversed entry before the reversed one.

## Descriptions

`description` holds the raw text lines that precede the pose(s) in `GrappleMap.txt`, verbatim:

- Line 0 is the **name**. Inside names, the two-character sequence backslash + `n` (written
  `\\n` in JSON) is a deliberate line break for display, e.g. `"side ctrl w/\\nnear open
  elbow\\nand crossface"`. The legacy pages replace it with a space or `<br>`. The name `...`
  marks an unnamed intermediate transition.
- `tags: a b c` lines are parsed into `tags`, and `properties: x y` lines into `properties`
  (whitespace-separated; there can be more than one such line).
- `ref: <source> @ <timestamp/page>` lines cite instructional material. `todo:` lines and other
  free text also occur. These lines are kept as they are and not parsed further.

## Line numbers

`line_nr` is the **0-based index of the entity's first pose line** in `GrappleMap.txt`.
Equivalently, it is the 1-based line number of its last description line. This is the value the
C++ code and the legacy UI (search page tooltips "@ line N") use. It is one past the description
because of a quirk in `readSeqs`. The description starts at `line_nr - description.length`
(0-based).

## Guarantees checked by the round-trip test

`tests/roundtrip.sh` (run by CI, and by the Docker `test` target) checks the export against
an independent Python decoder of `GrappleMap.txt` (`tests/check_json.py`):

- named nodes and transitions match the file's records one to one, in order: descriptions, names,
  tags, properties, line numbers and **every pose coordinate exactly** (in mm);
- a few hand-decoded joints are pinned;
- unnamed nodes come after all named nodes and carry no metadata;
- `detailed` and `bidirectional` agree with `properties`, and top-level `tags` is the union;
- every endpoint satisfies the reorientation equation above within tolerance;
- `incoming` and `outgoing` follow the rules in "Steps";
- and, separately, loading and re-saving the database reproduces it byte for byte.
