// Graph helpers over grapplemap.json: step endpoints, neighbours, shortest paths, and
// assembling a sequence of steps into one continuous animation (gm.js / composer.js `follow`).

import { getNode, getTransition } from "./load.ts";
import { centerPoses, composeReorientations, inverseReorientation, mirrorPose, reorient } from "./pose.ts";
import type { Endpoint, GrappleMapDb, Pose, Reorientation, Step } from "./types.ts";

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

/** A step's frames in playback order (reversed for reverse steps), in the transition's own frame. */
export function stepFrames(db: GrappleMapDb, s: Step): Pose[] {
  const f = getTransition(db, s.transition).frames;
  return s.reverse ? f.slice().reverse() : f.slice();
}

export interface Neighbour {
  node: number;
  step: Step;
  /** "out": `step` leads from the node to `node`; "in": `step` leads from `node` to the node. */
  direction: "in" | "out";
}

/**
 * Nodes adjacent to `node` via its outgoing and incoming steps (including the reverse steps of
 * bidirectional transitions), in that order. Like gm.js `neighbours`, a node can appear more
 * than once; use `neighbourNodes` for the distinct ids.
 */
export function neighbours(db: GrappleMapDb, node: number): Neighbour[] {
  const n = getNode(db, node);
  const r: Neighbour[] = [];
  for (const s of n.outgoing) r.push({ node: stepTo(db, s).node, step: s, direction: "out" });
  for (const s of n.incoming) r.push({ node: stepFrom(db, s).node, step: s, direction: "in" });
  return r;
}

/** Distinct adjacent node ids, ascending. */
export function neighbourNodes(db: GrappleMapDb, node: number): number[] {
  return [...new Set(neighbours(db, node).map((x) => x.node))].sort((a, b) => a - b);
}

/**
 * Shortest sequence of steps from `from` to `to`, following `outgoing` (directed; reverse steps
 * of bidirectional transitions included). Breadth-first, so it minimises the number of
 * transitions; ties go to lower transition ids. Returns [] when from === to, null if unreachable.
 */
export function shortestPath(db: GrappleMapDb, from: number, to: number): Step[] | null {
  getNode(db, from);
  getNode(db, to);
  if (from === to) return [];
  const prev = new Map<number, { node: number; step: Step }>();
  const seen = new Set<number>([from]);
  let frontier = [from];
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const n of frontier)
      for (const s of getNode(db, n).outgoing) {
        const m = stepTo(db, s).node;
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

/** Nodes reachable from `start` (either direction) through nodes satisfying `pred` (gm.js `grow`). */
export function grow(db: GrappleMapDb, start: number, pred: (node: number) => boolean): number[] {
  const yes: number[] = pred(start) ? [start] : [];
  const visited = new Set<number>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const item = queue.pop() as number;
    for (const { node } of neighbours(db, item)) {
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

/** True when each step starts at the node the previous step ended at. */
export function isConnectedPath(db: GrappleMapDb, steps: readonly Step[]): boolean {
  for (let i = 1; i < steps.length; i++)
    if (stepFrom(db, steps[i] as Step).node !== stepTo(db, steps[i - 1] as Step).node) return false;
  return true;
}

/** Parse the composer's URL format: "12,-34" = transition 12, then 34 reversed. */
export function parseSteps(s: string): Step[] {
  return s
    .split(",")
    .filter((x) => x !== "")
    .map((x) => {
      const reverse = x.startsWith("-");
      const transition = Number.parseInt(reverse ? x.slice(1) : x, 10);
      if (!Number.isInteger(transition) || transition < 0) throw new Error(`bad step: ${JSON.stringify(x)}`);
      return { transition, reverse };
    });
}

export function formatSteps(steps: readonly Step[]): string {
  return steps.map((s) => (s.reverse ? `-${s.transition}` : `${s.transition}`)).join(",");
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
 * coordinate frame (its `from` reorientation is not undone).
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
