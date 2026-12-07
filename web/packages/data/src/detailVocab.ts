// The detail layer's closed vocabularies (doc/details-format.md), in one place. Every enum is a
// frozen record keyed by the value stored in details.json, with the words the UI shows and the
// extra words search matches. Extending a vocabulary = adding a key here (and to the doc); the
// validator and the UI pick it up. Removing or renaming a key is a format change (bump
// DETAILS_FORMAT_VERSION).
//
// Sources (see ~/ai/docs/reports/Detailed grappling animation methods.md): the body regions are
// Ask-Pose-Unite's 17 coarse labels plus side, with grappling-specific additions (wrist, ankle,
// shin, heel, hip, armpit, ear, chin); gi targets follow judo kumikata (collar, lapel, sleeve)
// plus pants and belt; relations follow Labanotation's split of relationship type from body part
// and target; grip types and hand shapes are BJJ vocabulary (no published taxonomy covers them).

export interface VocabEntry {
  /** Plain-language words for the UI ("C-grip", "upper arm"). */
  label: string;
  /** Extra words search should match ("c grip", "palm to palm"). */
  terms?: readonly string[];
}

function vocab<K extends string>(entries: Record<K, VocabEntry>): Readonly<Record<K, Readonly<VocabEntry>>> {
  return vocabOf<VocabEntry>()(entries);
}

/** `vocab` with a richer entry type: `vocabOf<GripTypeEntry>()({ … })`. */
function vocabOf<E extends VocabEntry>() {
  return <K extends string>(entries: Record<K, E>): Readonly<Record<K, Readonly<E>>> => {
    for (const e of Object.values<E>(entries)) Object.freeze(e);
    return Object.freeze(entries);
  };
}

/**
 * Left/right of the body part's owner; "both" for a two-handed grip, both feet, …; "unknown"
 * (format 2) when the source doesn't fix the side (narration rarely does): it satisfies "paired
 * regions need a side", pose checks accept either side, and renderers draw no side-specific cue.
 */
export const SIDES = ["left", "right", "both", "unknown"] as const;
export type Side = (typeof SIDES)[number];

export interface BodyRegionEntry extends VocabEntry {
  /** A left/right pair (a hand) rather than a midline region (the neck). */
  paired: boolean;
}

/** Body regions: Ask-Pose-Unite's 17 coarse labels, then grappling-specific additions. */
export const BODY_REGIONS = vocabOf<BodyRegionEntry>()({
  // Ask-Pose-Unite (arXiv 2410.00309)
  hand: { label: "hand", paired: true },
  arm: { label: "arm", paired: true },
  leg: { label: "leg", paired: true },
  thigh: { label: "thigh", paired: true },
  chest: { label: "chest", paired: false },
  stomach: { label: "stomach", paired: false, terms: ["belly"] },
  back: { label: "back", paired: false },
  neck: { label: "neck", paired: false },
  face: { label: "face", paired: false },
  head: { label: "head", paired: false },
  foot: { label: "foot", paired: true },
  shoulder: { label: "shoulder", paired: true },
  elbow: { label: "elbow", paired: true },
  knee: { label: "knee", paired: true },
  forearm: { label: "forearm", paired: true },
  upper_arm: { label: "upper arm", paired: true, terms: ["biceps", "triceps"] },
  waist: { label: "waist", paired: false, terms: ["hips"] },
  // additions
  wrist: { label: "wrist", paired: true },
  ankle: { label: "ankle", paired: true },
  shin: { label: "shin", paired: true },
  heel: { label: "heel", paired: true },
  hip: { label: "hip", paired: true },
  armpit: { label: "armpit", paired: true },
  ear: { label: "ear", paired: true },
  chin: { label: "chin", paired: false },
});
export type BodyRegion = keyof typeof BODY_REGIONS;

/** Gi targets (judo kumikata: collar, lapel, sleeve; plus pants and belt). Gi-only labels. */
export const GI_TARGETS = vocab({
  collar: { label: "collar" },
  lapel: { label: "lapel" },
  sleeve: { label: "sleeve", terms: ["cuff"] },
  pant: { label: "pant leg", terms: ["pants", "pant"] },
  belt: { label: "belt" },
});
export type GiTarget = keyof typeof GI_TARGETS;

/** What the body part does to the target (Labanotation-style relationship type). */
export const RELATIONS = vocab({
  grip: { label: "grip", terms: ["grips", "gripping", "grab"] },
  hook: { label: "hook", terms: ["hooks", "hooks in", "hooking"] },
  post: { label: "post", terms: ["posted", "base"] },
  frame: { label: "frame", terms: ["frames", "framing"] },
  pressure: { label: "pressure", terms: ["weight", "pinning"] },
  head_position: { label: "head position", terms: ["head placement"] },
  underhook: { label: "underhook", terms: ["underhooks", "under"] },
  overhook: { label: "overhook", terms: ["overhooks", "whizzer", "over"] },
  inside: { label: "inside", terms: ["inside position"] },
  outside: { label: "outside" },
  wrap: { label: "wrap", terms: ["wrapped", "around"] },
});
export type Relation = keyof typeof RELATIONS;

/** Hand shapes the renderer can draw (procedural capsule fingers and thumb). */
export const HAND_SHAPES = vocab({
  open: { label: "open hand" },
  c_grip: { label: "C-grip" },
  gable: { label: "gable grip", terms: ["palm to palm"] },
  s_grip: { label: "S-grip" },
  four_fingers_in: { label: "four fingers in" },
  pistol: { label: "pistol grip" },
  fist: { label: "fist" },
  post: { label: "palm down" },
  cup: { label: "cupped hand" },
});
export type HandShape = keyof typeof HAND_SHAPES;

export interface GripTypeEntry extends VocabEntry {
  /** The hand shape drawn for this grip (a label's `hand_shape` overrides it). */
  hand: HandShape;
  /** Needs a gi (only valid with a gi target). */
  gi?: boolean;
}

/** Grip types (`relation: "grip"`). */
export const GRIP_TYPES = vocabOf<GripTypeEntry>()({
  c_grip: { label: "C-grip", terms: ["c grip", "c-grip"], hand: "c_grip" },
  gable: { label: "gable grip", terms: ["gable", "palm to palm", "palm-to-palm"], hand: "gable" },
  s_grip: { label: "S-grip", terms: ["s grip", "s-grip"], hand: "s_grip" },
  four_fingers_in: {
    label: "four fingers in",
    terms: ["four fingers in the collar", "fingers in"],
    hand: "four_fingers_in",
    gi: true,
  },
  pistol: { label: "pistol grip", terms: ["pistol sleeve grip", "pistol"], hand: "pistol", gi: true },
  wrist_control: { label: "wrist control", terms: ["wrist grip"], hand: "c_grip" },
  two_on_one: { label: "two-on-one", terms: ["2-on-1", "2 on 1", "russian tie"], hand: "c_grip" },
  seatbelt: { label: "seatbelt grip", terms: ["seat belt", "seatbelt"], hand: "c_grip" },
  monkey_grip: { label: "monkey grip", terms: ["hook grip", "no thumb"], hand: "cup" },
  collar_tie: { label: "collar tie", terms: ["collar-tie", "head control"], hand: "cup" },
  bicep_grip: { label: "biceps grip", terms: ["bicep", "biceps"], hand: "c_grip" },
});
export type GripType = keyof typeof GRIP_TYPES;

/** Qualifiers on a relation ("head low on the mat side", "hook inside", "cross-side grip"). */
export const MODIFIERS = vocab({
  mat_side: { label: "on the mat side", terms: ["mat side", "head to the mat"] },
  low: { label: "low" },
  high: { label: "high" },
  ear_to_ear: { label: "ear to ear", terms: ["ear-to-ear", "cheek to cheek"] },
  cross_side: { label: "cross-side", terms: ["cross", "cross grip"] },
  same_side: { label: "same-side", terms: ["same side"] },
  near_side: { label: "near side" },
  far_side: { label: "far side" },
  inside: { label: "inside", terms: ["hooks in"] },
  outside: { label: "outside" },
  deep: { label: "deep", terms: ["tight"] },
});
export type Modifier = keyof typeof MODIFIERS;

/** Whose body a target is on, from the label's player. */
export const TARGET_OWNERS = ["opponent", "self"] as const;
export type TargetOwner = (typeof TARGET_OWNERS)[number];

/** Review state: agent and machine drafts are "draft" until a person checks them. */
export const DETAIL_STATUSES = ["draft", "reviewed"] as const;
export type DetailStatus = (typeof DETAIL_STATUSES)[number];

/** Where a label comes from (see `DetailSource`). */
export const SOURCE_KINDS = vocab({
  "agent-draft": { label: "agent draft" },
  instructional: { label: "instructional" },
  user: { label: "user" },
  posecode: { label: "pose check" },
});
export type SourceKind = keyof typeof SOURCE_KINDS;

export function isKey<T extends object>(table: T, key: unknown): key is keyof T & string {
  return typeof key === "string" && Object.hasOwn(table, key);
}
