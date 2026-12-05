// Building the graph from GrappleMap.txt: a port of `loadGraph` (src/persistence.cpp) and the
// `Graph` constructor (src/graph.cpp). Records with one pose are the named positions, the rest
// are transitions; each transition's first and last frame is matched to a position up to
// reorientation (`isReoriented`), and an endpoint that matches none becomes a new unnamed
// position. The result is index-based, in the same order as the C++ loader (and
// grapplemap-tojson): named positions in file order, then unnamed ones in creation order.
//
// This is what the export (web/scripts/export.ts) and the id tools work from. Apps load the
// export instead (`loadGrappleMap`).

import { readSequences } from "./decode.ts";
import { isReoriented } from "./pose.ts";
import type { Pose, Reorientation } from "./types.ts";

export interface GraphEndpoint {
  /** Index into `GraphData.positions`. */
  position: number;
  reorientation: Reorientation;
}

export interface GraphStep {
  /** Index into `GraphData.transitions`. */
  transition: number;
  reverse: boolean;
}

export interface GraphPosition {
  /** Raw description lines; [] for an unnamed position. */
  description: string[];
  pose: Pose;
  /** 0-based index of the pose line in GrappleMap.txt; null for unnamed positions. */
  line_nr: number | null;
  incoming: GraphStep[];
  outgoing: GraphStep[];
}

export interface GraphTransition {
  description: string[];
  frames: Pose[];
  line_nr: number;
  detailed: boolean;
  bidirectional: boolean;
  from: GraphEndpoint;
  to: GraphEndpoint;
}

export interface GraphData {
  positions: GraphPosition[];
  transitions: GraphTransition[];
}

function sameLines(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((l, i) => l === b[i]);
}

/** Parse GrappleMap.txt into the position/transition graph (see the file comment). */
export function buildGraph(text: string): GraphData {
  const positions: GraphPosition[] = [];
  const transitions: GraphTransition[] = [];
  const sequences = readSequences(text);

  for (const s of sequences) {
    if (s.poses.length !== 1) continue;
    for (const p of positions)
      if (p.description.length > 0 && sameLines(p.description, s.description))
        throw new Error(`multiple positions named "${s.description[0]}"`);
    positions.push({
      description: s.description,
      pose: s.poses[0] as Pose,
      line_nr: s.line_nr,
      incoming: [],
      outgoing: [],
    });
  }

  const findOrAdd = (pose: Pose): GraphEndpoint => {
    for (let i = 0; i < positions.length; i++) {
      const r = isReoriented((positions[i] as GraphPosition).pose, pose);
      if (r) return { position: i, reorientation: r };
    }
    positions.push({ description: [], pose, line_nr: null, incoming: [], outgoing: [] });
    return {
      position: positions.length - 1,
      reorientation: { mirror: false, swap_players: false, angle: 0, offset: [0, 0, 0] },
    };
  };

  for (const s of sequences) {
    if (s.poses.length === 1) continue;
    const from = findOrAdd(s.poses[0] as Pose);
    const to = findOrAdd(s.poses[s.poses.length - 1] as Pose);
    transitions.push({
      description: s.description,
      frames: s.poses,
      line_nr: s.line_nr,
      detailed: s.detailed,
      bidirectional: s.bidirectional,
      from,
      to,
    });
  }

  // Graph::compute_in_out: by transition, forward entries before reversed ones.
  transitions.forEach((t, i) => {
    const from = positions[t.from.position] as GraphPosition;
    const to = positions[t.to.position] as GraphPosition;
    to.incoming.push({ transition: i, reverse: false });
    from.outgoing.push({ transition: i, reverse: false });
    if (t.bidirectional) {
      from.incoming.push({ transition: i, reverse: true });
      to.outgoing.push({ transition: i, reverse: true });
    }
  });

  return { positions, transitions };
}
