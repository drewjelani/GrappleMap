import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildGraph,
  encodeDatabaseText,
  type Pose,
  type RawSequence,
  readSequences,
  reorient,
  type Vec3,
} from "../packages/data/src/index.ts";
import { dbText, graph, idsPath } from "../packages/data/test/db.ts";
import {
  checkIds,
  formatIdsFile,
  ID_ALPHABET,
  type IdsFile,
  md5Hex,
  mintId,
  parseIdsFile,
  reidentify,
} from "./lib/ids.ts";

const committed = () => parseIdsFile(readFileSync(idsPath, "utf8"));
const md5 = () => md5Hex(readFileSync(new URL("../../GrappleMap.txt", import.meta.url)));

describe("mintId", () => {
  it("is deterministic, URL-safe and avoids taken ids", () => {
    const a = mintId("p", "x", new Set());
    expect(a).toMatch(new RegExp(`^p_[${ID_ALPHABET}]{8}$`));
    expect(mintId("p", "x", new Set())).toBe(a);
    expect(mintId("t", "x", new Set())).not.toBe(a.replace("p_", "t_"));
    const b = mintId("p", "x", new Set([a]));
    expect(b).not.toBe(a);
    expect(b).toMatch(/^p_/);
  });
});

describe("data/ids.json", () => {
  it("is consistent with GrappleMap.txt", () => {
    expect(checkIds(committed(), graph(), md5())).toEqual([]);
  });

  it("re-identification is idempotent on the current database (byte-identical file, nothing minted)", () => {
    const text = readFileSync(idsPath, "utf8");
    const { ids, report } = reidentify(committed(), graph(), md5());
    expect(formatIdsFile(ids)).toBe(text);
    expect(report.positions.minted).toEqual([]);
    expect(report.transitions.minted).toEqual([]);
    expect(report.positions.kept).toBe(725);
    expect(report.transitions.kept).toBe(1485);
  });

  it("minting from scratch reproduces the committed ids (deterministic minting)", () => {
    const { ids } = reidentify(null, graph(), md5());
    expect(ids.positions.map((p) => p.id)).toEqual(committed().positions.map((p) => p.id));
    expect(ids.transitions.map((t) => t.id)).toEqual(committed().transitions.map((t) => t.id));
  });
});

// ── synthetic database edits ─────────────────────────────────────────────────────────────────

function edit(f: (seqs: RawSequence[]) => void): {
  ids: IdsFile;
  report: ReturnType<typeof reidentify>["report"];
  next: ReturnType<typeof buildGraph>;
} {
  const seqs = readSequences(dbText());
  f(seqs);
  const text = encodeDatabaseText(seqs);
  const next = buildGraph(text);
  const { ids, report } = reidentify(committed(), next, md5Hex(text));
  expect(checkIds(ids, next, md5Hex(text))).toEqual([]);
  return { ids, report, next };
}

const positionRecords = (seqs: RawSequence[]) => seqs.filter((s) => s.poses.length === 1);
const nameOf = (s: RawSequence) => s.description[0] ?? "";
const idByName = (ids: IdsFile, name: string) => ids.positions.find((p) => p.name === name)?.id;
const transitionIdByName = (ids: IdsFile, name: string) =>
  ids.transitions.filter((t) => t.name === name).map((t) => t.id);

function movePlayer(p: Pose, player: 0 | 1, dx: number): Pose {
  const moved = p[player].map(([x, y, z]): Vec3 => [x + dx, y, z]);
  return player === 0 ? [moved, p[1]] : [p[0], moved];
}

describe("re-identification after database edits", () => {
  it("a position inserted at the top of the file shifts every index but no id", () => {
    const old = committed();
    const { ids, report } = edit((seqs) => {
      const base = positionRecords(seqs)[0] as RawSequence;
      // A genuinely new position: the blue player moved 0.6 m away (not a reorientation of anything).
      seqs.unshift({
        ...base,
        description: ["brand new position", "tags: new_tag"],
        poses: [movePlayer(base.poses[0] as Pose, 1, 0.6)],
      });
    });
    expect(report.positions.minted.length).toBe(1);
    expect(report.positions.minted[0]).toContain("brand new position");
    expect(ids.positions[0]?.name).toBe("brand new position");
    // Everything else keeps its id, now at index + 1.
    expect(ids.positions.slice(1).map((p) => p.id)).toEqual(old.positions.map((p) => p.id));
    expect(ids.transitions.map((t) => t.id)).toEqual(old.transitions.map((t) => t.id));
    expect(report.positions.retired).toEqual([]);
    expect(report.transitions.retired).toEqual([]);
  });

  it("renamed positions and transitions keep their ids", () => {
    const old = committed();
    const { ids, report } = edit((seqs) => {
      const p = positionRecords(seqs)[3] as RawSequence;
      p.description = ["renamed position", ...p.description.slice(1)];
      const t = seqs.find((s) => s.poses.length > 1 && nameOf(s) !== "...") as RawSequence;
      t.description = ["renamed transition", ...t.description.slice(1)];
    });
    expect(ids.positions[3]?.id).toBe(old.positions[3]?.id);
    expect(ids.positions[3]?.name).toBe("renamed position");
    expect(transitionIdByName(ids, "renamed transition")).toEqual([old.transitions[0]?.id]);
    expect(report.positions.changed.length).toBe(1);
    expect(report.transitions.changed.length).toBe(1);
    expect(report.positions.minted.length + report.transitions.minted.length).toBe(0);
  });

  it("a deleted transition is retired (with the unnamed endpoint only it created); ids are never reused", () => {
    const old = committed();
    const g = graph();
    // A transition whose `to` is an unnamed position that no other transition touches.
    const idx = g.transitions.findIndex((t) => {
      const to = g.positions[t.to.position];
      return to?.line_nr === null && to.incoming.length + to.outgoing.length === (t.bidirectional ? 2 : 1);
    });
    expect(idx).toBeGreaterThanOrEqual(0);
    const goneT = old.transitions[idx]?.id as string;
    const goneP = old.positions[g.transitions[idx]?.to.position ?? -1]?.id as string;
    const { ids, report } = edit((seqs) => {
      const transitions = seqs.filter((s) => s.poses.length > 1);
      seqs.splice(seqs.indexOf(transitions[idx] as RawSequence), 1);
    });
    expect(ids.transitions.map((t) => t.id)).not.toContain(goneT);
    expect(ids.positions.map((p) => p.id)).not.toContain(goneP);
    expect(ids.retired.transitions.map((r) => r.entry.id)).toEqual([goneT]);
    expect(ids.retired.positions.map((r) => r.entry.id)).toEqual([goneP]);
    expect(report.transitions.kept).toBe(1484);
    // Re-adding the same transition later mints a new id instead of reusing the retired one.
    const readded = reidentify(ids, graph(), md5());
    expect(readded.ids.transitions[idx]?.id).not.toBe(goneT);
    expect(readded.report.transitions.minted.length).toBe(1);
  });

  it("deleting a named position: its pose lives on as an unnamed endpoint and keeps the id", () => {
    const old = committed();
    const { ids, report } = edit((seqs) => {
      seqs.splice(seqs.indexOf(positionRecords(seqs)[0] as RawSequence), 1);
    });
    const p0 = old.positions[0]?.id as string;
    const now = ids.positions.find((p) => p.id === p0);
    expect(now?.name).toBeNull();
    expect(report.positions.changed.join("\n")).toContain(p0);
    expect(ids.transitions.map((t) => t.id)).toEqual(old.transitions.map((t) => t.id));
  });

  it("nudged poses keep their ids: within the tolerance (and so do the transitions), and a bigger edit by name", () => {
    const old = committed();
    const small = edit((seqs) => {
      const p = positionRecords(seqs)[5] as RawSequence;
      const pose = p.poses[0] as Pose;
      // 1 cm on one joint, then the whole position turned and moved (a reorientation).
      const hand = pose[0][16] as Vec3;
      pose[0][16] = [hand[0] + 0.01, hand[1], hand[2]];
      p.poses[0] = reorient(pose, { mirror: false, swap_players: false, angle: 0.7, offset: [0.2, 0, -0.1] });
    });
    expect(small.ids.positions.map((p) => p.id)).toEqual(old.positions.map((p) => p.id));
    expect(small.ids.transitions.map((t) => t.id)).toEqual(old.transitions.map((t) => t.id));
    expect(small.report.positions.changed.length).toBe(1);

    const big = edit((seqs) => {
      const p = positionRecords(seqs)[5] as RawSequence;
      const pose = p.poses[0] as Pose;
      const hand = pose[0][16] as Vec3;
      pose[0][16] = [hand[0] + 0.2, hand[1], hand[2]]; // beyond the 4 cm tolerance
    });
    expect(idByName(big.ids, big.ids.positions[5]?.name ?? "")).toBe(old.positions[5]?.id);
    // The transitions that started/ended there now get new unnamed endpoints, but keep their ids.
    expect(big.ids.transitions.map((t) => t.id)).toEqual(old.transitions.map((t) => t.id));
    expect(big.report.transitions.retired).toEqual([]);
  });
});
