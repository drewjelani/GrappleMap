// Graph helpers over the loaded database: step endpoints, neighbours, shortest paths, and
// assembling a sequence of steps into one continuous animation (gm.js / composer.js `follow`).
// Everything is addressed by stable ids.

import { getPosition, getTransition, requireFrames } from "./load.ts";
import { centerPoses, composeReorientations, inverseReorientation, mirrorPose, reorient } from "./pose.ts";
import type { Endpoint, GrappleMapDb, Pose, PositionId, Reorientation, Step, TransitionId } from "./types.ts";

/** Where a step starts (the transition's `to` endpoint when reversed). */
export function stepFrom(db: GrappleMapDb, s: Step): Endpoint {
  const t = getTransition(db, s.transition);
  return s.reverse ? t.to : t.from;
}

/** Where a step ends. */
export function stepTo(db: GrappleMapDb, s: Step): Endpoint {
  const t = getTransition(db, s.transition);
  return s.reverse ? t.from : t.to;
}

/**
 * A step's frames in playback order (reversed for reverse steps), in the transition's own frame.
 * The frames must be loaded (`ensureFrames`).
 */
export function stepFrames(db: GrappleMapDb, s: Step): Pose[] {
  const f = requireFrames(db, s.transition);
  return s.reverse ? f.slice().reverse() : f.slice();
}

export interface Neighbour {
  position: PositionId;
  step: Step;
  /** "out": `step` leads from the position to `position`; "in": from `position` to the position. */
  direction: "in" | "out";
}

/**
 * Positions adjacent to `position` via its outgoing and incoming steps (including the reverse
 * steps of bidirectional transitions), in that order. Like gm.js `neighbours`, a position can
 * appear more than once; use `neighbourPositions` for the distinct ids.
 */
export function neighbours(db: GrappleMapDb, position: PositionId): Neighbour[] {
  const n = getPosition(db, position);
  const r: Neighbour[] = [];
  for (const s of n.outgoing) r.push({ position: stepTo(db, s).position, step: s, direction: "out" });
  for (const s of n.incoming) r.push({ position: stepFrom(db, s).position, step: s, direction: "in" });
  return r;
}

/** Distinct adjacent position ids, in export order. */
export function neighbourPositions(db: GrappleMapDb, position: PositionId): PositionId[] {
  return [...new Set(neighbours(db, position).map((x) => x.position))].sort(
    (a, b) => getPosition(db, a).index - getPosition(db, b).index,
  );
}

/**
 * Shortest sequence of steps from `from` to `to`, following `outgoing` (directed; reverse steps
 * of bidirectional transitions included). Breadth-first, so it minimises the number of
 * transitions; ties go to the earlier step in `outgoing`. Returns [] when from === to, null if
 * unreachable.
 */
export function shortestPath(db: GrappleMapDb, from: PositionId, to: PositionId): Step[] | null {
  getPosition(db, from);
  getPosition(db, to);
  if (from === to) return [];
  const prev = new Map<PositionId, { node: PositionId; step: Step }>();
  const seen = new Set<PositionId>([from]);
  let frontier = [from];
  while (frontier.length > 0) {
    const next: PositionId[] = [];
    for (const n of frontier)
      for (const s of getPosition(db, n).outgoing) {
        const m = stepTo(db, s).position;
        if (seen.has(m)) continue;
        seen.add(m);
        prev.set(m, { node: n, step: s });
        if (m === to) {
          const path: Step[] = [];
          for (let c = to; c !== from; ) {
            const p = prev.get(c);
            if (!p) break;
            path.push(p.step);
            c = p.node;
          }
          return path.reverse();
        }
        next.push(m);
      }
    frontier = next;
  }
  return null;
}

/** Positions reachable from `start` (either direction) through positions satisfying `pred` (gm.js `grow`). */
export function grow(db: GrappleMapDb, start: PositionId, pred: (position: PositionId) => boolean): PositionId[] {
  const yes: PositionId[] = pred(start) ? [start] : [];
  const visited = new Set<PositionId>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const item = queue.pop() as PositionId;
    for (const { position: node } of neighbours(db, item)) {
      if (visited.has(node)) continue;
      visited.add(node);
      if (pred(node)) {
        yes.push(node);
        queue.push(node);
      }
    }
  }
  return yes;
}

/** True when each step starts at the position the previous step ended at. */
export function isConnectedPath(db: GrappleMapDb, steps: readonly Step[]): boolean {
  for (let i = 1; i < steps.length; i++)
    if (stepFrom(db, steps[i] as Step).position !== stepTo(db, steps[i - 1] as Step).position) return false;
  return true;
}

/** The distinct transitions of some steps, in order (e.g. for `ensureFrames`). */
export function stepTransitions(steps: readonly Step[]): TransitionId[] {
  return [...new Set(steps.map((s) => s.transition))];
}

const STEP_RE = /^(-?)(t_[0-9a-hjkmnp-tv-z]{8})$/;

/** Parse the composer's URL format: "t_aaaaaaaa,-t_bbbbbbbb" = the first, then the second reversed. */
export function parseSteps(s: string): Step[] {
  return s
    .split(",")
    .filter((x) => x !== "")
    .map((x) => {
      const m = STEP_RE.exec(x);
      if (!m) throw new Error(`bad step: ${JSON.stringify(x)}`);
      return { transition: m[2] as TransitionId, reverse: m[1] === "-" };
    });
}

export function formatSteps(steps: readonly Step[]): string {
  return steps.map((s) => (s.reverse ? `-${s.transition}` : s.transition)).join(",");
}

/** An index-based step from a legacy composer URL ("12,-34"): transition index and direction. */
export interface LegacyStep {
  index: number;
  reverse: boolean;
}

/** Parse the legacy composer format "12,-34" (transition 12, then 34 reversed); null if it isn't one. */
export function parseLegacySteps(s: string): LegacyStep[] | null {
  const parts = s.split(",").filter((x) => x !== "");
  if (parts.length === 0 || !parts.every((x) => /^-?\d+$/.test(x))) return null;
  return parts.map((x) => ({ index: Number(x.replace("-", "")), reverse: x.startsWith("-") }));
}

/** Resolve legacy steps through the alias table (`legacy_index`); null if any is unknown. */
export function resolveLegacySteps(db: GrappleMapDb, steps: readonly LegacyStep[]): Step[] | null {
  const r: Step[] = [];
  for (const s of steps) {
    const t = db.legacyTransition(s.index);
    if (!t) return null;
    r.push({ transition: t.id, reverse: s.reverse });
  }
  return r;
}

export interface FollowOptions {
  /** Mirror the whole sequence (composer "mirror" button). */
  mirror?: boolean;
  /** Translate so the average Core position is at the origin (default true, as in the composer). */
  center?: boolean;
}

/**
 * Concatenate the steps' keyframes into one continuous sequence (composer.js `follow`): each
 * transition is reoriented into the coordinate frame where the previous one ended, so there is
 * no jump at the joins. The shared frame at each join appears once. The first step keeps its own
 * coordinate frame (its `from` reorientation is not undone). The frames must be loaded
 * (`ensureFrames(db, stepTransitions(steps))`).
 */
export function followSteps(db: GrappleMapDb, steps: readonly Step[], options: FollowOptions = {}): Pose[] {
  const r: Pose[] = [];
  let reo: Reorientation | null = null;
  steps.forEach((step, i) => {
    if (i === 0) {
      // Deviation from composer.js, which starts from a copy of the first step's `from`
      // reorientation (applying it to frames that are already in the transition's frame; with
      // swap_players set that flips the colours). Here the first step plays as stored.
      reo = { mirror: false, swap_players: false, angle: 0, offset: [0, 0, 0] };
    } else {
      const prev = steps[i - 1] as Step;
      reo = composeReorientations(
        composeReorientations(inverseReorientation(stepFrom(db, step).reorientation), stepTo(db, prev).reorientation),
        reo as Reorientation,
      );
    }
    if (r.length > 0) r.pop();
    const current = reo as Reorientation;
    for (const f of stepFrames(db, step)) r.push(reorient(f, current));
  });
  let out = options.mirror ? r.map(mirrorPose) : r;
  if (options.center ?? true) out = centerPoses(out);
  return out;
}

/**
 * A random drill (gm.js `random_path`): start at a random node and keep taking random outgoing
 * steps (never the same transition twice in a row) until the sequence has at least `minFrames`
 * keyframes at playback density (non-detailed transitions count double, as in the composer).
 * Restarts from a new random position at dead ends. Needs no frames. `random` returns values in [0, 1).
 */
export function randomPath(db: GrappleMapDb, minFrames = 64, random: () => number = Math.random): Step[] {
  const pick = (n: number) => Math.min(Math.floor(random() * n), n - 1);
  const framesOf = (s: Step) => {
    const t = getTransition(db, s.transition);
    return t.detailed ? t.frame_count : t.frame_count * 2 - 1;
  };
  const randomPosition = () => (db.positions[pick(db.positions.length)] as { id: PositionId }).id;
  let steps: Step[] = [];
  let frames = 0;
  let node = randomPosition();
  // Guard against graphs without any usable cycle: give up after a generous number of tries.
  for (let tries = 0; frames < minFrames && tries < 100_000; tries++) {
    const choices = getPosition(db, node).outgoing;
    const step = choices.length > 0 ? (choices[pick(choices.length)] as Step) : null;
    const last = steps[steps.length - 1];
    if (step && (!last || last.transition !== step.transition)) {
      steps.push(step);
      frames += framesOf(step);
      node = stepTo(db, step).position;
    } else if (!step || choices.length === 1) {
      steps = [];
      frames = 0;
      node = randomPosition();
    }
  }
  return steps;
}

export interface SubgraphEdge {
  transition: TransitionId;
  from: PositionId;
  to: PositionId;
}

/**
 * The explorer's graph (explorer.js `node_selection_changed`): the selected positions, plus (with
 * `expand`) every position one transition away from a selected one, and all transitions whose two
 * endpoints are in that set. Positions in first-seen order (selection first), edges in export order.
 */
export function explorerSubgraph(
  db: GrappleMapDb,
  selected: readonly PositionId[],
  options: { expand?: boolean } = {},
): { nodes: PositionId[]; edges: SubgraphEdge[] } {
  const set = new Set<PositionId>();
  const nodes: PositionId[] = [];
  const add = (n: PositionId) => {
    if (!set.has(n)) {
      set.add(n);
      nodes.push(n);
    }
  };
  for (const n of selected) {
    getPosition(db, n);
    add(n);
  }
  if (options.expand ?? true) for (const n of selected) for (const x of neighbours(db, n)) add(x.position);
  const edges: SubgraphEdge[] = [];
  for (const t of db.transitions)
    if (set.has(t.from.position) && set.has(t.to.position))
      edges.push({ transition: t.id, from: t.from.position, to: t.to.position });
  return { nodes, edges };
}
