# Detail labels (`details.json`), format 1

GrappleMap models each player as 23 joints drawn as capsules. Each hand is a three-point paddle
(wrist, hand, fingers): there is no thumb, no finger articulation, no contact model and no gi.
That's enough for broad strokes, but not for the details that define a technique: a C-grip or a
gable grip, a foot inside or outside the hip, hooks in, the head down on the mat side of an arm
triangle.

The **detail layer** adds those as symbolic, sourced, reviewable labels, kept next to the
database:

- **`data/details.json`** in this repository is the source. It is public domain, like
  `GrappleMap.txt`.
- The export (`npm run export`, [json-format.md](json-format.md)) validates it against the
  database, pose-checks every label, and writes it to `details.json` next to `index.json`, with
  `db_md5` added. `manifest.json` lists it under `details`, and the `data-latest` release
  attaches it.
- `@grapplemap/data` has the types, validator, vocabularies, pose checks, plain-language text and
  search; `@grapplemap/player` draws the labels (opt-in); the app lists them on position and move
  pages.

The design basis is `~/ai/docs/reports/Detailed grappling animation methods.md`. In short:
labels are discrete facts that are cheaper to source, verify and render than geometry, and every
later stage (assisted labelling from instructional transcripts, contact-driven IK, skinned
bodies) consumes exactly this kind of region-pair contact label.

```bash
cd web
npm run details:check                       # validate + pose-check data/details.json (exit 1 on contradictions)
npm run details:propose -- p_w9mmd6dz       # candidate labels from geometry, for a reviewer
npm run details:propose -- t_yktqhtv7@2     # … at keyframe 2 of a transition
```

## File

```ts
interface DetailsFile {
  format: "grapplemap-details";
  format_version: 1;
  db_md5?: string;                 // set by the export: the database the labels were checked against
  license?: string;
  positions: Record<PositionId, DetailLabel[]>;     // keyed by stable id (p_…)
  transitions: Record<TransitionId, DetailLabel[]>; // keyed by stable id (t_…)
}

interface DetailLabel {
  id: string;                      // "l_" + 8 base32 characters, unique in the file, permanent
  frames?: [first: number, last: number]; // transitions only: keyframes (0-based, inclusive, as stored); omitted = all
  player: "top" | "bottom";        // whose body part (see "Players and sides")
  part: { region: BodyRegion; side?: Side };
  relation: Relation;
  grip?: GripType;                 // required for relation "grip", not allowed otherwise
  hand_shape?: HandShape;          // the hand shape to draw, if not the grip's default
  target:
    | { kind: "body"; whose: "opponent" | "self"; region: BodyRegion; side?: Side }
    | { kind: "gi"; whose: "opponent" | "self"; garment: GiTarget; side?: Side } // gi-only labels
    | { kind: "mat" };
  modifiers?: Modifier[];
  note?: string;                   // free text
  confidence: number;              // 0–1: how sure the author is
  source:
    | { kind: "agent-draft"; agent?: string }   // drafted from general knowledge, no citation
    | { kind: "instructional"; instructional: string; episode?: string | null; t_start: number; t_end: number } // seconds
    | { kind: "user"; user?: string }
    | { kind: "posecode" };                      // a machine proposal (never stored as reviewed)
  status: "draft" | "reviewed";
  review?: { by: string; date: string };       // optional review record (ISO date)
  pose_check_override?: string;                // why a label is kept although the pose contradicts it
}
```

Example (from the mounted arm triangle, `p_66r2yn4n`):

```json
{
  "id": "l_rrxv69fx",
  "player": "top",
  "part": { "region": "head" },
  "relation": "head_position",
  "target": { "kind": "body", "whose": "opponent", "region": "upper_arm", "side": "left" },
  "modifiers": ["mat_side", "low"],
  "note": "Head down on the mat beside the trapped arm, pinning it against bottom's neck.",
  "confidence": 0.8,
  "source": { "kind": "agent-draft", "agent": "claude-opus-5.5 (stage 1 drafts)" },
  "status": "draft"
}
```

shown as "Top: head on the mat side, low, beside bottom's left upper arm".

Validation (`parseDetailsFile`; the export and `npm run details:check`): the format marker and
version, well-formed and unique ids, every enum value from the vocabularies, a side on paired
regions, a grip type exactly on grips, gi grips (`four_fingers_in`, `pistol`) only on gi targets,
`frames` only on transitions and in order, confidence in 0–1, a valid source, and no unknown
fields on labels (they would be silently lost). `checkDetailsAgainstDb` then checks that every id
exists and every frame range fits the transition. Unknown **top-level** keys are allowed, so
fields can be added without a version bump. Removing or renaming a vocabulary value, or changing
a field's meaning, bumps `format_version`.

## Vocabularies

All closed enums live in one file, `web/packages/data/src/detailVocab.ts`, each value with its
UI words and extra search terms. To extend a vocabulary, add a key there and here.

| Enum | Values |
|---|---|
| `Side` | `left`, `right`, `both` |
| `BodyRegion` | Ask-Pose-Unite's 17 coarse labels: `hand`, `arm`, `leg`, `thigh`, `chest`, `stomach`, `back`, `neck`, `face`, `head`, `foot`, `shoulder`, `elbow`, `knee`, `forearm`, `upper_arm`, `waist`; plus `wrist`, `ankle`, `shin`, `heel`, `hip`, `armpit`, `ear`, `chin` |
| `GiTarget` | `collar`, `lapel`, `sleeve`, `pant`, `belt` (judo kumikata targets plus pants and belt) |
| `Relation` | `grip`, `hook`, `post`, `frame`, `pressure`, `head_position`, `underhook`, `overhook`, `inside`, `outside`, `wrap` |
| `GripType` | `c_grip`, `gable`, `s_grip`, `four_fingers_in` (gi), `pistol` (gi), `wrist_control`, `two_on_one`, `seatbelt`, `monkey_grip`, `collar_tie`, `bicep_grip` |
| `HandShape` | `open`, `c_grip`, `gable`, `s_grip`, `four_fingers_in`, `pistol`, `fist`, `post` (palm down), `cup` |
| `Modifier` | `mat_side`, `low`, `high`, `ear_to_ear`, `cross_side`, `same_side`, `near_side`, `far_side`, `inside`, `outside`, `deep` |

The region list follows Ask-Pose-Unite (arXiv 2410.00309), which groups the 75-region
FlickrCI3D body partition into 17 coarse labels plus a side, and uses them as a closed vocabulary
for VLM contact labelling. A later move to a skinned body can therefore ground each region as a
vertex set. Paired regions need a side. Midline regions may take one to mean "that side of it":
`{ region: "head", side: "left" }` is the left side of the head.

The **relation** says what the part does, and the target says to what (the Labanotation split of
relationship type from body part and target part). For example:

- "Bottom: left foot, hook inside top's right thigh" is relation `hook` with modifier `inside`.
- "Top: head on the mat side, low, beside bottom's left upper arm" is relation `head_position`
  with modifiers `mat_side` and `low`.
- "Top: both hands clasped, gable grip" is relation `grip`, grip type `gable`, part
  `hand`/`both`, and target `self hand`/`both`.

GrappleMap.txt is no-gi throughout, so the shipped drafts use no gi targets. The gi vocabulary is
there for gi data and later labels.

## Players and sides

Labels refer to the data **as stored**, so they don't depend on how a page shows it:

- **Positions:** `player` is the role in the position (player 0, red, is top). Sides are the
  joints' own anatomical sides in the stored pose.
- **Transitions:** `player` is the role in the transition's **`from`** position: the role the
  `top`/`bottom` properties use (`roles.ts`). Sides and `frames` refer to the keyframes as stored
  in the frames file. In those keyframes, top is player `from.reorientation.swap_players ? 1 : 0`
  (`storedPlayerOfRole`).

`resolveDetails(db, details, target, { mirror })` maps labels onto what a player shows, exactly
as `playbackFrames` transforms the frames:

- It applies the role-swap rules: in a reversed sweep, the sweeper is "Top" at the start of what
  is shown.
- It flips sides when the shown frames are a mirror image. Canonical orientation can mirror a
  pose, and so can the view's ⇄ button.
- It maps keyframes to shown keyframe indices (reversed, and doubled for non-`detailed`
  transitions).

A test checks this on every shipped label. In both directions and with both mirrorings, the
label's pose-check verdict on the shown frames equals the verdict on the stored frames.

Joint names are anatomical in the database's right-handed, y-up frame: forward = (neck − core) ×
(right shoulder − left shoulder), which agrees with the feet in 155 of 167 standing poses.

## Pose checks

Posecodes (PoseScript-style, `posecodes.ts`) are deterministic geometric facts computed from the
23 joints. Each body region is approximated by capsules between joints (`regionGeometry`; gi
targets by `giGeometry`), and the checks are:

| Check | Applies to | Passes when |
|---|---|---|
| contact | grip, hook, post, frame, pressure | part and target surfaces within 10 cm |
| contact (near) | wrap, underhook, overhook, head_position | within 16 cm |
| on the mat | target `mat` | the part within 8 cm of y = 0 |
| inside / outside | relation or modifier `inside`/`outside`, paired body target | the part's centre is between the target's left and right (`mediolateral`), or beyond the named side |
| side | a midline target with a side | the part is on that side of the target player's midline (`lateralSide`) |
| head on the mat side / low / high / ear to ear | a head with those modifiers | head ≤ 32 cm high / below the other's shoulders / above them / heads within 6 cm |

`checkDetail(label, poses, actor)` runs the checks on a position's pose, or on the keyframes of a
transition label's interval. A check passes if it holds in at least half of those frames. Any
failing check makes the label a **contradiction**.

The export reports contradictions in its output. `npm run details:check` and the Vitest suite
fail on them, unless a label carries `pose_check_override` with a reason. Use that when a person
knows better than the coarse pose. The thresholds are deliberately coarse: the checks catch
wrong sides and wrong parts, not millimetres.

The same predicates also **propose** labels (`proposeDetails`, `npm run details:propose`):

- hands touching the other player become grips;
- hands on the mat become posts;
- feet inside the other player's hips or thighs become hooks;
- heads beside or below the other's head become head placement.

Proposals are `status: "draft"`, `source: { kind: "posecode" }`, confidence 0.3, and are never
accepted automatically.

## Rendering

`GrappleMapPlayer` / `GrappleMapPose` take opt-in props: `details?: DetailsDb`,
`highlightDetail?: string | null` and `detailMarkers?: boolean`. Without them nothing changes.
`GrappleMapScene` takes the resolved form, `details?: { labels, highlight?, markers?, heads? }`.
Per frame, `detailOverlay(pose, labels, progress, highlight)` picks the labels active at the
current keyframe, and `DetailMesh` draws them:

- **Procedural hands** (`hands.ts`). The palm frame comes from the wrist → hand → fingers joints.
  Those bend by about 60°, and the palm faces the way they bend. When the label has a contact
  point, the palm turns toward it; for a post, it turns to face down. Four fingers and a thumb
  (15 capsules) are posed by the hand shape, and the database's single finger segment of that
  hand is hidden. The presets are joint angles: open, C-grip, gable, S-grip, four fingers in,
  pistol, fist, post (palm down) and cup. Two-handed grips (gable, S-grip) draw each hand's half.
- **Head cues:** a nose cone on each head shows which way the face points, and a ring marks a
  head in a head-placement label.
- **Foot cues:** a bright sleeve over heel → toe for hooks and inside/outside labels.
- **Contact markers:** a glowing dot at each active label's contact point (toggleable).

The highlighted label is drawn in green (`DETAIL_COLORS`). Everything is drawn with 7 fixed-size
instanced meshes, so the draw-call count stays constant and frames allocate nothing in three.js.
Thumbnails don't draw details.

## What stage 2 needs from this format

Stage 2 is assisted labelling from instructional transcripts (Whisper ASR → LLM candidates → VLM
check → pose check → human review). It plugs in as follows:

- **Source:** `{ kind: "instructional", instructional, episode, t_start, t_end }` carries the
  transcript window. Stage 2 should add the transcript quote as `note` (or a new optional
  `evidence` field, which would need a format bump since unknown label fields are rejected) and
  set its own `confidence`.
- **Ids:** label ids are permanent. A review edits a label in place, sets `status: "reviewed"` and
  `review: { by, date }`, and never reuses an id.
- **Pose check:** this is the geometric contradiction step of the pipeline. Candidates that fail
  are dropped or sent back for review; a reviewer can keep one with `pose_check_override`.
- **Laterality:** VLMs are weakest at left/right. Stage 2 can resolve sides as the drafts did: draw
  the label without trusting its sides, and keep the orientation that fits the pose.
- **Unknowns:** the schema has no "occluded/unknown" value. A pipeline should leave out a label it
  can't decide rather than guess (or add `unknown` to `Side` with a format bump).
