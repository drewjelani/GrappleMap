// Stage 2 of the detail layer: candidates → review items (pose check, sides, keyframes, dedupe),
// and applying review decisions to details.json and a review file.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type DetailLabel, type DetailsFileJson, parseDetailsFile } from "../packages/data/src/index.ts";
import { repoDb } from "./lib/memory.ts";
import { DEFAULT_DETAILS } from "./lib/repo.ts";
import { applyReview, parseDecisions } from "./lib/review.ts";
import {
  CANDIDATES_FORMAT,
  type CandidateClaim,
  type CandidateItem,
  checkCandidates,
  phaseWindow,
  type ReviewItem,
} from "./lib/stage2.ts";

const db = repoDb();
const shipped = (): DetailsFileJson => parseDetailsFile(JSON.parse(readFileSync(DEFAULT_DETAILS, "utf8")));

const DLR = "p_3dy93zay"; // standing vs de la riva (bottom's hooking foot inside top's lead thigh)
const ARM_TRIANGLE = "p_66r2yn4n"; // stage-1 label l_rrxv69fx: top's head low on the mat side by bottom's left upper arm
const FIRST_HOOK = "t_pa4fsfvx"; // parallel turtle w/ seatbelt → turtle w/ seatbelt and near hook

const clip = {
  instructor: "A. Coach",
  instructional: "Some Instructional",
  episode: "S01E02 Guard",
  t_start: 100,
  t_end: 280,
  timestamp: "00:01:40",
  text: "private excerpt",
  score: 9,
};

function claim(over: Partial<CandidateClaim> = {}): CandidateClaim {
  return {
    player: "bottom",
    part: { region: "foot", side: "unknown" },
    relation: "hook",
    target: { kind: "body", whose: "opponent", region: "thigh", side: "unknown" },
    modifiers: ["inside"],
    note: "Hooking foot inside the lead leg.",
    confidence: 0.8,
    evidence: [{ clip: 0, t_start: 120, t_end: 150 }],
    ...over,
  };
}

function item(gid: string, claims: CandidateClaim[], over: Partial<CandidateItem> = {}): CandidateItem {
  const kind = gid.startsWith("p_") ? "position" : "transition";
  return { gid, kind, name: gid, context: "", clips: [clip], claims, corroborations: [], ...over };
}

/** The shipped labels without the de la Riva ones (so claims there are new, not corroborations). */
function base(): DetailsFileJson {
  const d = shipped();
  delete d.positions[DLR];
  return d;
}

const run = (items: CandidateItem[], details = base()) =>
  checkCandidates(db, details, { format: CANDIDATES_FORMAT, agent: "test-model", items });

describe("stage 2 candidates → review items", () => {
  it("turns a claim into a format 2 draft with evidence and resolves its sides from the pose", () => {
    const { review, report } = run([item(DLR, [claim()])]);
    expect(report.proposed).toBe(1);
    const l = review[0]?.labels[0] as DetailLabel;
    expect(l.id).toMatch(/^l_[0-9a-hjkmnp-tv-z]{8}$/);
    expect(l.status).toBe("draft");
    expect(l.source).toEqual({ kind: "instructional", agent: "test-model" });
    expect(l.evidence).toEqual([
      {
        instructional: "Some Instructional",
        episode: "S01E02 Guard",
        instructor: "A. Coach",
        t_start: 120,
        t_end: 150,
      },
    ]);
    // Both feet are near the lead leg, so the foot's side isn't fixed here (see the next test).
    expect(["left", "unknown"]).toContain(l.part.side);
    expect(review[0]?.clips[0]).toEqual({
      instructor: "A. Coach",
      instructional: "Some Instructional",
      episode: "S01E02 Guard",
      timestamp: "00:01:40",
      text: "private excerpt",
      score: 9,
    });
    expect(Object.keys(l)[0]).toBe("id");
    // Deterministic ids: a rerun gives the same id.
    expect(run([item(DLR, [claim()])]).review[0]?.labels[0]?.id).toBe(l.id);
  });

  it("fixes an unknown side when only one assignment fits the pose", () => {
    const d = base();
    delete d.positions[ARM_TRIANGLE];
    const head = claim({
      player: "top",
      part: { region: "head" },
      relation: "head_position",
      target: { kind: "body", whose: "opponent", region: "upper_arm", side: "unknown" },
      modifiers: ["low"],
    });
    const { review, report } = run([item(ARM_TRIANGLE, [head])], d);
    expect(review[0]?.labels[0]?.target).toEqual({
      kind: "body",
      whose: "opponent",
      region: "upper_arm",
      side: "left",
    });
    expect(report.sidesResolved).toBe(1);
  });

  it("drops claims the pose contradicts, invalid vocabulary, gi grips and uncited claims", () => {
    const { review, report } = run([
      item(DLR, [
        claim({ part: { region: "head" }, relation: "head_position", modifiers: [] }), // head nowhere near the thigh
        claim({ target: { kind: "body", whose: "opponent", region: "butt" } }),
        claim({
          part: { region: "hand", side: "unknown" },
          relation: "grip",
          grip: "four_fingers_in",
          target: { kind: "gi", whose: "opponent", garment: "collar" },
        }),
        claim({ evidence: [{ clip: 7, t_start: 0, t_end: 1 }] }),
      ]),
    ]);
    expect(review).toEqual([]);
    expect(report.contradicted).toHaveLength(1);
    expect(report.invalid).toHaveLength(3);
  });

  it("drops unknown modifiers, keeps the claim", () => {
    const { review } = run([item(DLR, [claim({ modifiers: ["inside", "tight"] })])]);
    expect(review[0]?.labels[0]?.modifiers).toEqual(["inside"]);
  });

  it("reports a claim matching a stage-1 label as a corroboration, not a new label", () => {
    const { review, report } = run([
      item(ARM_TRIANGLE, [
        claim({
          player: "top",
          part: { region: "head" },
          relation: "head_position",
          target: { kind: "body", whose: "opponent", region: "upper_arm", side: "unknown" },
          modifiers: ["low"],
        }),
      ]),
    ]);
    expect(report.proposed).toBe(0);
    expect(report.corroboratedByClaims).toBe(1);
    expect(review[0]?.labels).toEqual([]);
    expect(review[0]?.corroborates).toEqual([
      {
        label_id: "l_rrxv69fx",
        evidence: [
          {
            instructional: "Some Instructional",
            episode: "S01E02 Guard",
            instructor: "A. Coach",
            t_start: 120,
            t_end: 150,
          },
        ],
      },
    ]);
  });

  it("merges duplicate claims of an item (evidence union) and keeps model corroborations of real labels", () => {
    const two = [claim(), claim({ evidence: [{ clip: 0, t_start: 200, t_end: 230 }] })];
    const { review, report } = run([
      item(DLR, two, {
        corroborations: [
          { label_id: "l_rrxv69fx", evidence: [{ clip: 0, t_start: 1, t_end: 2 }] }, // not this item's label
        ],
      }),
    ]);
    expect(report.merged).toBe(1);
    expect(review[0]?.labels[0]?.evidence).toHaveLength(2);
    expect(review[0]?.corroborates).toEqual([]);
  });

  it("aligns phased transition claims to keyframes where the pose agrees", () => {
    expect(phaseWindow("start", 6)).toEqual([0, 1]);
    expect(phaseWindow("end", 6)).toEqual([4, 5]);
    expect(phaseWindow("middle", 6)).toEqual([2, 3]);
    expect(phaseWindow("throughout", 6)).toBeNull();
    const seatbelt = claim({
      player: "top",
      part: { region: "hand", side: "both" },
      relation: "grip",
      grip: "seatbelt",
      target: { kind: "body", whose: "self", region: "hand", side: "both" },
      modifiers: [],
    });
    const hook = claim({
      player: "top",
      part: { region: "foot", side: "unknown" },
      relation: "hook",
      target: { kind: "body", whose: "opponent", region: "thigh", side: "unknown" },
      modifiers: ["inside"],
      phase: "end",
    });
    const { review, report } = run([item(FIRST_HOOK, [seatbelt, hook])], { ...shipped(), transitions: {} });
    const t = db.transition(FIRST_HOOK);
    const labels = review[0]?.labels ?? [];
    for (const l of labels) {
      if (!l.frames) continue;
      expect(l.frames[1]).toBeLessThan(t?.frame_count ?? 0);
    }
    // The hook goes in at the end of the move: if placed on a keyframe run, the run reaches the end window.
    const n = t?.frame_count ?? 0;
    const end = phaseWindow("end", n) as [number, number];
    const h = labels.find((l) => l.relation === "hook");
    if (h?.frames) expect(h.frames[1]).toBeGreaterThanOrEqual(end[0]);
    expect(report.contradicted.length + labels.length).toBe(2);
  });
});

// ── review ───────────────────────────────────────────────────────────────────────────────────

const WHO = { by: "reviewer", date: "2026-12-06" };

function proposals(): ReviewItem[] {
  const { review } = run([
    item(DLR, [claim()], {
      corroborations: [],
    }),
    item(ARM_TRIANGLE, [], {
      corroborations: [{ label_id: "l_rrxv69fx", evidence: [{ clip: 0, t_start: 130, t_end: 140 }] }],
    }),
  ]);
  return review;
}

const find = (d: DetailsFileJson, id: string) =>
  [...Object.values(d.positions), ...Object.values(d.transitions)].flat().find((l) => l.id === id);

describe("apply-review", () => {
  it("parses decisions strictly", () => {
    expect(parseDecisions({ l_rrxv69fx: { verdict: "approve" } })).toEqual({ l_rrxv69fx: { verdict: "approve" } });
    expect(() => parseDecisions({ l_rrxv69fx: { verdict: "maybe" } })).toThrow();
    expect(() => parseDecisions({ x: { verdict: "drop" } })).toThrow();
    expect(() => parseDecisions({ l_rrxv69fx: { verdict: "edit" } })).toThrow(/needs a note/);
    expect(() => parseDecisions({ l_rrxv69fx: { verdict: "drop", why: "x" } })).toThrow(/unknown field/);
  });

  it("approve: a proposal is merged as reviewed; a corroborated stage-1 label gains its evidence", () => {
    const props = proposals();
    const newId = props[0]?.labels[0]?.id as string;
    const r = applyReview(
      shipped(),
      { [newId]: { verdict: "approve" }, l_rrxv69fx: { verdict: "approve", note: "checked" } },
      props,
      WHO,
    );
    expect(r.report.approved.sort()).toEqual([newId, "l_rrxv69fx"].sort());
    const merged = r.details.positions[DLR]?.find((l) => l.id === newId);
    expect(merged?.status).toBe("reviewed");
    expect(merged?.review).toEqual(WHO);
    const s1 = find(r.details, "l_rrxv69fx");
    expect(s1?.status).toBe("reviewed");
    expect(s1?.review).toEqual({ ...WHO, note: "checked" });
    expect(s1?.evidence).toHaveLength(1);
    expect(s1?.source.kind).toBe("agent-draft");
    // The result is a valid format 2 file.
    expect(() => parseDetailsFile(JSON.parse(JSON.stringify(r.details)))).not.toThrow();
    expect(r.details.format_version).toBe(2);
  });

  it("drop removes, edit keeps a draft with the note (details.json and the review file)", () => {
    const props = proposals();
    const newId = props[0]?.labels[0]?.id as string;
    const r = applyReview(
      shipped(),
      { [newId]: { verdict: "edit", note: "which foot?" }, l_wq7v907x: { verdict: "drop" } },
      props,
      WHO,
    );
    expect(find(r.details, "l_wq7v907x")).toBeUndefined();
    expect(find(r.details, newId)).toBeUndefined();
    expect(r.proposals?.[0]?.labels[0]?.review).toEqual({ ...WHO, note: "which foot?" });
    expect(r.proposals?.[0]?.labels[0]?.status).toBe("draft");
    const r2 = applyReview(shipped(), { l_rrxv69fx: { verdict: "edit", note: "head higher?" } }, null, WHO);
    expect(find(r2.details, "l_rrxv69fx")?.review?.note).toBe("head higher?");
    expect(find(r2.details, "l_rrxv69fx")?.status).toBe("draft");
  });

  it("is idempotent", () => {
    const props = proposals();
    const newId = props[0]?.labels[0]?.id as string;
    const decisions = parseDecisions({
      [newId]: { verdict: "approve" },
      l_rrxv69fx: { verdict: "approve" },
      l_wq7v907x: { verdict: "drop" },
    });
    const once = applyReview(shipped(), decisions, props, WHO);
    const twice = applyReview(once.details, decisions, once.proposals, { by: "someone else", date: "2027-01-01" });
    expect(twice.details).toEqual(once.details);
    expect(twice.report.approved).toEqual([]);
    expect(twice.report.unchanged.sort()).toEqual([newId, "l_rrxv69fx", "l_wq7v907x"].sort());
    expect(twice.report.dropped).toEqual([]);
  });

  it("rejects unknown label ids (except drops of labels already gone)", () => {
    expect(() => applyReview(shipped(), { l_zzzzzzzz: { verdict: "approve" } }, null, WHO)).toThrow(/no label/);
    expect(() => applyReview(shipped(), { l_zzzzzzzz: { verdict: "edit", note: "x" } }, null, WHO)).toThrow();
    expect(applyReview(shipped(), { l_zzzzzzzz: { verdict: "drop" } }, null, WHO).report.unchanged).toEqual([
      "l_zzzzzzzz",
    ]);
  });
});
