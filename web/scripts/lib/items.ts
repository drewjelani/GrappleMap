// The database's named positions and transitions as a flat list, for labelling pipelines
// (`node scripts/details.ts items`): ids, names, tags, endpoints, and whether details.json
// already has labels for them.

import { readFileSync } from "node:fs";
import { type DetailsFileJson, type GrappleMapDb, parseDetailsFile } from "../../packages/data/src/index.ts";

export interface ItemInfo {
  gid: string;
  kind: "position" | "transition";
  name: string | null;
  tags: string[];
  /** Has labels in details.json. */
  stage1: boolean;
  /** Positions: number of incoming and outgoing steps. */
  deg?: number;
  /** Transitions: endpoint names, keyframe count, and who performs the move. */
  from?: string | null;
  to?: string | null;
  frames?: number;
  top?: boolean;
  bottom?: boolean;
}

export function readDetailsFile(path: string): DetailsFileJson {
  return parseDetailsFile(JSON.parse(readFileSync(path, "utf8")));
}

export function itemsList(db: GrappleMapDb, details: DetailsFileJson): ItemInfo[] {
  const positions: ItemInfo[] = db.positions
    .filter((p) => p.name)
    .map((p) => ({
      gid: p.id,
      kind: "position",
      name: p.name,
      tags: p.tags,
      stage1: (details.positions[p.id]?.length ?? 0) > 0,
      deg: p.incoming.length + p.outgoing.length,
    }));
  const transitions: ItemInfo[] = db.transitions.map((t) => ({
    gid: t.id,
    kind: "transition",
    name: t.name,
    tags: t.tags,
    stage1: (details.transitions[t.id]?.length ?? 0) > 0,
    from: db.position(t.from.position)?.name ?? null,
    to: db.position(t.to.position)?.name ?? null,
    frames: t.frame_count,
    top: t.top,
    bottom: t.bottom,
  }));
  return [...positions, ...transitions];
}
