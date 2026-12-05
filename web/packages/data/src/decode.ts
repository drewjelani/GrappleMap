// Decoder for the raw GrappleMap.txt database format: a port of decodePosition, readSeqs and
// operator<< in src/persistence.cpp. The format is described in doc/json-format.md ("How poses
// are stored in GrappleMap.txt").
//
// This only splits the file into records; `buildGraph` (build.ts) builds the graph from them.

import { JOINT_COUNT, type PlayerPose, type Pose } from "./types.ts";

const BASE62 = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Characters taken by one encoded pose: 4 lines of 4 spaces + 69 digits + newline. */
export const ENCODED_POSE_SIZE = 2 * JOINT_COUNT * 3 * 2 + 4 * 5;

function fromBase62(code: number): number {
  if (code >= 97 && code <= 122) return code - 97; // a-z
  if (code >= 65 && code <= 90) return code - 65 + 26; // A-Z
  if (code >= 48 && code <= 57) return code - 48 + 52; // 0-9
  throw new Error(`not a base 62 digit: ${JSON.stringify(String.fromCharCode(code))}`);
}

function isSpace(code: number): boolean {
  // std::isspace in the C locale: space, \t, \n, \v, \f, \r
  return code === 32 || (code >= 9 && code <= 13);
}

/**
 * Decode one pose starting at `start` in `text` (whitespace between digits is skipped).
 * Values are computed from integer millimetres, so they equal what `JSON.parse` gives for
 * grapplemap-tojson's output.
 */
export function decodePose(text: string, start = 0): Pose {
  let i = start;
  const digit = (): number => {
    while (i < text.length && isSpace(text.charCodeAt(i))) i++;
    if (i >= text.length) throw new Error("unexpected end of pose");
    return fromBase62(text.charCodeAt(i++));
  };
  const mm = (): number => digit() * 62 + digit();

  const players: PlayerPose[] = [[], []];
  for (const player of players)
    for (let j = 0; j < JOINT_COUNT; j++) {
      const x = mm();
      const y = mm();
      const z = mm();
      player.push([(x - 2000) / 1000, y / 1000, (z - 2000) / 1000]);
    }
  return players as Pose;
}

/** Encode a pose in the database's text format (4 indented lines, each ending in a newline). */
export function encodePose(pose: Pose): string {
  let s = "";
  const g = (d: number) => {
    const i = Math.round(d * 1000);
    if (i < 0 || i >= 4000) throw new RangeError(`coordinate out of range: ${d}`);
    s += BASE62.charAt(Math.floor(i / 62)) + BASE62.charAt(i % 62);
  };
  for (const player of pose)
    for (const [x, y, z] of player) {
      g(x + 2);
      g(y);
      g(z + 2);
    }
  const n = s.length / 4;
  let out = "";
  for (let i = 0; i < 4; i++) out += `    ${s.slice(i * n, (i + 1) * n)}\n`;
  return out;
}

/** A pose as the export stores it: the 276 base62 digits of `encodePose`, without whitespace. */
export function encodeCompactPose(pose: Pose): string {
  return encodePose(pose).replace(/\s+/g, "");
}

/** One record of GrappleMap.txt: description lines followed by one or more poses. */
export interface RawSequence {
  description: string[];
  poses: Pose[];
  /** 0-based index of the record's first pose line in GrappleMap.txt (the export's `line_nr`). */
  line_nr: number;
  detailed: boolean;
  bidirectional: boolean;
}

/** Words on `prefix` lines (e.g. "tags:", "properties:"), sorted and deduplicated like std::set. */
export function wordsInDescription(description: readonly string[], prefix: string): string[] {
  const r = new Set<string>();
  for (const line of description)
    if (line.startsWith(prefix)) for (const w of line.slice(prefix.length).split(/\s+/)) if (w !== "") r.add(w);
  return [...r].sort(byteOrder);
}

/** std::string ordering (byte order of UTF-8); for ASCII this is code unit order. */
export function byteOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Port of readSeqs: split the database text into records, in file order. */
export function readSequences(text: string): RawSequence[] {
  const out: RawSequence[] = [];
  let desc: string[] = [];
  let lastWasPose = false;
  let lineNr = 0;
  let b = 0;
  const e = text.length;

  while (b < e) {
    const isPose = text.charCodeAt(b) === 32;
    if (isPose) {
      if (!lastWasPose) {
        if (desc.length === 0) throw new Error(`line ${lineNr}: pose without a description`);
        const props = wordsInDescription(desc, "properties:");
        out.push({
          description: desc,
          poses: [],
          // readSeqs computes `line_nr - desc.size()` after `move(desc)` in the same braced
          // initializer, so desc is already empty: the value is the first pose line's index.
          line_nr: lineNr,
          detailed: props.includes("detailed"),
          bidirectional: props.includes("bidirectional"),
        });
        desc = [];
      }
      if (e - b < ENCODED_POSE_SIZE) throw new Error(`line ${lineNr}: truncated pose`);
      const last = out[out.length - 1];
      if (last) last.poses.push(decodePose(text, b));
      b += ENCODED_POSE_SIZE;
      lineNr += 4;
    } else {
      const t = b;
      while (b !== e && text.charCodeAt(b) !== 10) b++;
      desc.push(text.slice(t, b));
      lineNr++;
      if (b !== e) b++;
    }
    lastWasPose = isPose;
  }
  return out;
}

/**
 * Port of `loadGraph`'s split: records with exactly one pose are named positions, the rest are
 * transitions. Both keep file order, which is the order of `nodes` (named part) and
 * `transitions` in grapplemap.json.
 */
export function parseDatabaseText(text: string): { positions: RawSequence[]; transitions: RawSequence[] } {
  const positions: RawSequence[] = [];
  const transitions: RawSequence[] = [];
  for (const s of readSequences(text)) (s.poses.length === 1 ? positions : transitions).push(s);
  return { positions, transitions };
}

/** Serialize records back to the database format (inverse of readSequences). */
export function encodeDatabaseText(sequences: readonly RawSequence[]): string {
  let s = "";
  for (const seq of sequences) {
    for (const line of seq.description) s += `${line}\n`;
    for (const p of seq.poses) s += encodePose(p);
  }
  return s;
}
