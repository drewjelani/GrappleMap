// The detail layer: schema validation, the shipped data/details.json, posecode predicates on known
// positions, role swaps and mirroring of transition labels, hand-shape geometry, search.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  checkDetail,
  checkDetailsAgainstDb,
  citationWords,
  contactWithMat,
  createDetails,
  type DetailLabel,
  type DetailsFileJson,
  DetailsFormatError,
  describeDetail,
  detailCitations,
  detailOverlay,
  flipSide,
  getTransition,
  HAND_CAPSULE_COUNT,
  HAND_SHAPES,
  type HandShape,
  handCapsules,
  headHeight,
  Joint,
  labelPoses,
  lateralSide,
  mediolateral,
  type PlaybackTarget,
  type Pose,
  palmFrame,
  parseDetailsFile,
  playbackFrames,
  proposeDetails,
  rankedSearch,
  regionGeometry,
  resolveDetails,
  sourceWords,
  stepSwapsRoles,
  storedPlayerOfRole,
  suggestCorrection,
  type Vec3,
} from "../src/index.ts";
import { db, exported } from "./db.ts";

const detailsPath = new URL("../../../../data/details.json", import.meta.url);
const shipped = (): DetailsFileJson => parseDetailsFile(JSON.parse(readFileSync(detailsPath, "utf8")));
const details = () => createDetails(shipped());

const ARM_TRIANGLE = "p_66r2yn4n"; // mounted arm triangle
const BACK = "p_1rfvehe2"; // straight back w/ seatbelt
const BUTTERFLY = "p_w9mmd6dz"; // distance seated butterfly
const DLR = "p_3dy93zay"; // standing vs de la riva
const MOUNT = "p_43rw0pcw";

function label(over: Partial<DetailLabel> = {}): DetailLabel {
  return {
    id: "l_00000000",
    player: "top",
    part: { region: "hand", side: "right" },
    relation: "grip",
    grip: "c_grip",
    target: { kind: "body", whose: "opponent", region: "wrist", side: "left" },
    confidence: 0.5,
    source: { kind: "agent-draft" },
    status: "draft",
    ...over,
  };
}

function file(
  positions: Record<string, unknown[]> = {},
  transitions: Record<string, unknown[]> = {},
  format_version = 2,
): unknown {
  return { format: "grapplemap-details", format_version, positions, transitions };
}

const EVIDENCE = {
  instructional: "Some DVD",
  episode: "S01E02 Mount",
  instructor: "A. Coach",
  t_start: 191,
  t_end: 214,
};

describe("details.json schema", () => {
  it("accepts a well-formed file and keeps unknown top-level keys", () => {
    const f = parseDetailsFile({ ...(file({ [MOUNT]: [label()] }) as object), extra: 1 });
    expect(f.positions[MOUNT]?.[0]?.grip).toBe("c_grip");
    expect((f as unknown as { extra: number }).extra).toBe(1);
  });

  const bad: [string, unknown][] = [
    ["wrong format", { ...(file() as object), format: "x" }],
    ["unsupported version", { ...(file() as object), format_version: 3 }],
    ["malformed entity id", file({ p_bad: [label()] })],
    ["malformed label id", file({ [MOUNT]: [label({ id: "l_1" })] })],
    ["duplicate label ids", file({ [MOUNT]: [label(), label()] })],
    ["unknown region", file({ [MOUNT]: [{ ...label(), part: { region: "toenail", side: "left" } }] })],
    ["paired region without a side", file({ [MOUNT]: [label({ part: { region: "hand" } })] })],
    ["grip without a grip type", file({ [MOUNT]: [{ ...label(), grip: undefined }] })],
    ["grip type on a non-grip", file({ [MOUNT]: [label({ relation: "hook" })] })],
    ["gi grip on a body target", file({ [MOUNT]: [label({ grip: "four_fingers_in" })] })],
    ["frames on a position label", file({ [MOUNT]: [label({ frames: [0, 1] })] })],
    ["frames out of order", file({}, { t_yktqhtv7: [label({ frames: [2, 1] })] })],
    ["confidence above 1", file({ [MOUNT]: [label({ confidence: 1.2 })] })],
    ["unknown label field", file({ [MOUNT]: [{ ...label(), colour: "red" }] })],
    ["unknown modifier", file({ [MOUNT]: [{ ...label(), modifiers: ["sideways"] }] })],
    ["reviewed machine proposal", file({ [MOUNT]: [label({ status: "reviewed", source: { kind: "posecode" } })] })],
    [
      "instructional with t_end < t_start",
      file({ [MOUNT]: [label({ source: { kind: "instructional", instructional: "X", t_start: 9, t_end: 3 } })] }),
    ],
    // format 2
    ["instructional without evidence or citation", file({ [MOUNT]: [label({ source: { kind: "instructional" } })] })],
    ["empty evidence", file({ [MOUNT]: [label({ evidence: [] })] })],
    [
      "a transcript quote in evidence",
      file({ [MOUNT]: [{ ...label(), evidence: [{ ...EVIDENCE, quote: "words from the video" }] }] }),
    ],
    ["evidence with t_end < t_start", file({ [MOUNT]: [label({ evidence: [{ ...EVIDENCE, t_end: 1 }] })] })],
    ["unknown source field", file({ [MOUNT]: [label({ source: { kind: "instructional", text: "x" } as never })] })],
    ["unknown review field", file({ [MOUNT]: [{ ...label(), review: { by: "a", date: "2026-12-06", ok: 1 } }] })],
    // format 2 features in a format 1 file
    ["side unknown in format 1", file({ [MOUNT]: [label({ part: { region: "hand", side: "unknown" } })] }, {}, 1)],
    ["evidence in format 1", file({ [MOUNT]: [label({ evidence: [EVIDENCE] })] }, {}, 1)],
    [
      "a review note in format 1",
      file({ [MOUNT]: [label({ review: { by: "a", date: "2026-12-06", note: "x" } })] }, {}, 1),
    ],
    [
      "an instructional source without a citation in format 1",
      file({ [MOUNT]: [label({ source: { kind: "instructional" }, evidence: [EVIDENCE] })] }, {}, 1),
    ],
  ];
  it.each(bad)("rejects %s", (_, value) => {
    expect(() => parseDetailsFile(value)).toThrow(DetailsFormatError);
  });

  it("accepts gi targets and instructional sources", () => {
    const l = label({
      grip: "four_fingers_in",
      target: { kind: "gi", whose: "opponent", garment: "collar", side: "left" },
      source: { kind: "instructional", instructional: "Some DVD", episode: "Vol 2", t_start: 61, t_end: 75 },
    });
    expect(() => parseDetailsFile(file({ [MOUNT]: [l] }))).not.toThrow();
    expect(describeDetail(l)).toBe("Top: right hand, four fingers in on bottom's left collar");
  });

  it("reads format 1 files", () => {
    const l = label({ source: { kind: "instructional", instructional: "X", t_start: 3, t_end: 9 } });
    const f = parseDetailsFile(file({ [MOUNT]: [l] }, {}, 1));
    expect(f.format_version).toBe(1);
    expect(f.positions[MOUNT]?.[0]?.source).toEqual(l.source);
  });

  it("format 2: evidence, side unknown, review notes", () => {
    const l = label({
      part: { region: "hand", side: "unknown" },
      target: { kind: "body", whose: "opponent", region: "wrist", side: "unknown" },
      source: { kind: "instructional", agent: "some model" },
      evidence: [EVIDENCE, { instructional: "Other", t_start: 0, t_end: 30 }],
      review: { by: "reviewer", date: "2026-12-06", note: "which hand?" },
    });
    const f = parseDetailsFile(file({ [MOUNT]: [l] }));
    expect(f.positions[MOUNT]?.[0]).toEqual(l);
    expect(describeDetail(l)).toBe("Top: hand, C-grip on bottom's wrist");
    expect(sourceWords(l)).toBe("A. Coach, Some DVD, S01E02 Mount @ 3:11–3:34 (+1 more)");
    expect(detailCitations(l)).toHaveLength(2);
    expect(citationWords({ instructional: "T", t_start: 3725, t_end: 3790 })).toBe("T @ 1:02:05–1:03:10");
    const corroborated = label({ evidence: [EVIDENCE] });
    expect(sourceWords(corroborated)).toBe("agent draft, 1 citation");
  });

  it("checks ids and frame ranges against the database", () => {
    const f = parseDetailsFile(
      file({ p_00000000: [label()] }, { t_yktqhtv7: [label({ id: "l_00000001", frames: [0, 99] })] }),
    );
    const problems = checkDetailsAgainstDb(f, db());
    expect(problems).toHaveLength(2);
    expect(problems.join("\n")).toMatch(/no such position/);
    expect(problems.join("\n")).toMatch(/beyond the last keyframe/);
  });
});

describe("the shipped details (data/details.json)", () => {
  it("parses, matches the database and covers about 50 positions and moves", () => {
    const f = shipped();
    expect(checkDetailsAgainstDb(f, db())).toEqual([]);
    const items = Object.keys(f.positions).length + Object.keys(f.transitions).length;
    expect(items).toBeGreaterThanOrEqual(45);
    for (const l of [...Object.values(f.positions), ...Object.values(f.transitions)].flat()) {
      expect(l.status).toBe("draft");
      expect(l.source.kind).toBe("agent-draft");
      expect(l.confidence).toBeLessThanOrEqual(0.85);
    }
  });

  it("has no pose contradictions (the export's checks)", () => {
    const checks = exported().detailChecks;
    expect(checks.length).toBeGreaterThan(100);
    const bad = checks.filter((c) => c.result.status === "contradiction" && !c.overridden);
    expect(bad.map((c) => `${c.entity} ${c.label.id} ${describeDetail(c.label)}`)).toEqual([]);
  });

  it("is written into the export with the database's md5", () => {
    const text = exported().files.get("details.json");
    expect(text).toBeDefined();
    const f = parseDetailsFile(JSON.parse(text ?? "{}"));
    expect(f.db_md5).toBe(exported().index.db_md5);
  });
});

describe("posecodes on known positions", () => {
  const pose = (id: string): Pose => {
    const p = db().position(id);
    if (!p) throw new Error(id);
    return p.pose;
  };

  it("mounted arm triangle: top's head is low, on bottom's left, beside the trapped left arm", () => {
    const p = pose(ARM_TRIANGLE);
    expect(lateralSide(p[1], p[0][Joint.Head] as Vec3).side).toBe("left");
    expect(headHeight(p[0], p[1]).aboveMat).toBeLessThan(0.3);
    const ok = checkDetail(
      {
        part: { region: "head" },
        relation: "head_position",
        target: { kind: "body", whose: "opponent", region: "upper_arm", side: "left" },
        modifiers: ["mat_side", "low"],
      },
      [p],
      0,
    );
    expect(ok.status).toBe("ok");
    // The same head on the other arm contradicts the pose.
    const wrong = checkDetail(
      {
        part: { region: "head" },
        relation: "head_position",
        target: { kind: "body", whose: "opponent", region: "upper_arm", side: "right" },
      },
      [p],
      0,
    );
    expect(wrong.status).toBe("contradiction");
  });

  it("seated butterfly: both of bottom's feet are inside top's thighs", () => {
    const p = pose(BUTTERFLY);
    for (const side of ["left", "right"] as const) {
      const foot = regionGeometry(p[1], "foot", side)[0]?.a as Vec3;
      expect(mediolateral(p[0], "thigh", foot).position).toBe("inside");
    }
  });

  it("de la Riva: the hooking foot is inside the lead thigh; the far foot is not inside the near hip", () => {
    const p = pose(DLR);
    const hook = checkDetail(
      {
        part: { region: "foot", side: "left" },
        relation: "hook",
        target: { kind: "body", whose: "opponent", region: "thigh", side: "right" },
        modifiers: ["inside"],
      },
      [p],
      1,
    );
    expect(hook.status).toBe("ok");
    const outside = checkDetail(
      {
        part: { region: "foot", side: "left" },
        relation: "outside",
        target: { kind: "body", whose: "opponent", region: "thigh", side: "right" },
      },
      [p],
      1,
    );
    expect(outside.status).toBe("contradiction");
  });

  it("side unknown: either side may satisfy the checks, wrong parts still fail", () => {
    const p = pose(DLR);
    const unknownHook = checkDetail(
      {
        part: { region: "foot", side: "unknown" },
        relation: "hook",
        target: { kind: "body", whose: "opponent", region: "thigh", side: "unknown" },
        modifiers: ["inside"],
      },
      [p],
      1,
    );
    expect(unknownHook.status).toBe("ok");
    // The head of the de la Riva player is nowhere near the standing player's thigh.
    const wrongPart = checkDetail(
      {
        part: { region: "head" },
        relation: "head_position",
        target: { kind: "body", whose: "opponent", region: "thigh", side: "unknown" },
      },
      [p],
      1,
    );
    expect(wrongPart.status).toBe("contradiction");
    // Head beside the arm-triangle arm, side unknown: passes (the side check needs left/right).
    const head = checkDetail(
      {
        part: { region: "head" },
        relation: "head_position",
        target: { kind: "body", whose: "opponent", region: "upper_arm", side: "unknown" },
        modifiers: ["low"],
      },
      [pose(ARM_TRIANGLE)],
      0,
    );
    expect(head.status).toBe("ok");
  });

  it("side unknown: kept by mirroring, no side-specific hand or foot cue, still a marker", () => {
    expect(flipSide("unknown", true)).toBe("unknown");
    expect(flipSide("left", true)).toBe("right");
    const l = label({
      part: { region: "hand", side: "unknown" },
      target: { kind: "body", whose: "opponent", region: "neck" },
      grip: "collar_tie",
    });
    const shown = { label: l, player: 0, part: l.part, target: l.target, keyframes: null } as const;
    const o = detailOverlay(pose(MOUNT), [{ ...shown, role: "top", targetPlayer: 1, text: "" }], null, l.id);
    expect(o.hands).toEqual([]);
    expect(o.markers).toHaveLength(1);
  });

  it("mount: top's hands are on the mat", () => {
    const p = pose(MOUNT);
    for (const side of ["left", "right"] as const)
      expect(contactWithMat(regionGeometry(p[0], "hand", side)).gap).toBeLessThan(0.05);
  });

  it("proposes candidate labels (never reviewed) from geometry", () => {
    const ps = proposeDetails(pose(BUTTERFLY));
    const hooks = ps.filter((x) => x.relation === "hook" && x.player === "bottom");
    expect(hooks.map((x) => x.part.side).sort()).toEqual(["left", "right"]);
    expect(ps.every((x) => x.status === "draft" && x.source.kind === "posecode")).toBe(true);
    const back = proposeDetails(pose(BACK));
    expect(back.some((x) => x.player === "top" && x.relation === "hook")).toBe(true);
  });
});

describe("resolving labels onto what a player shows", () => {
  it("names the arm triangle in plain language", () => {
    const r = resolveDetails(db(), details(), { kind: "position", position: ARM_TRIANGLE });
    const texts = r.map((d) => d.text);
    expect(texts).toContain("Top: head on the mat side, low, beside bottom's left upper arm");
    expect(texts).toContain("Top: both hands clasped, gable grip");
    expect(r.every((d) => d.keyframes === null)).toBe(true);
  });

  it("flips sides with the view's mirroring", () => {
    const a = resolveDetails(db(), details(), { kind: "position", position: ARM_TRIANGLE });
    const b = resolveDetails(db(), details(), { kind: "position", position: ARM_TRIANGLE }, { mirror: true });
    expect(a[0]?.target).toMatchObject({ side: "left" });
    expect(b[0]?.target).toMatchObject({ side: "right" });
    expect(b[0]?.text).toMatch(/bottom's right upper arm/);
  });

  it("applies the role swap of a sweep: the sweeper is bottom going forward, top played in reverse", () => {
    const id = "t_qzpyh4ms"; // butterfly sweep to mount (bottom's move; roles swap)
    const t = getTransition(db(), id);
    expect(stepSwapsRoles(db(), { transition: id, reverse: false })).toBe(true);
    expect(
      details()
        .transition(id)
        .every((l) => l.player === "bottom"),
    ).toBe(true);
    const fwd = resolveDetails(db(), details(), { kind: "transition", transition: id });
    const rev = resolveDetails(db(), details(), { kind: "transition", transition: id, reverse: true });
    expect(fwd.every((d) => d.role === "bottom" && d.player === 1)).toBe(true);
    expect(rev.every((d) => d.role === "top" && d.player === 0)).toBe(true);
    // Keyframes 0–3 of 9 (densified ×2): the start forward, the end in reverse.
    expect(fwd[0]?.keyframes).toEqual([0, 6]);
    const last = (t.frame_count - 1) * 2;
    expect(rev[0]?.keyframes).toEqual([last - 6, last]);
    expect(storedPlayerOfRole(db(), id, "bottom")).toBe(t.from.reorientation.swap_players ? 0 : 1);
  });

  // The strongest check of the mapping: every shipped label gives the same pose-check verdict on
  // the shown frames (swapped, reoriented, mirrored, reversed, densified) as on the stored ones.
  it("keeps every label's pose-check verdict on the shown frames, both directions, both mirrorings", () => {
    const d = details();
    const targets: { target: PlaybackTarget; entity: { kind: "position" | "transition"; id: string } }[] = [];
    for (const id of d.positionIds)
      targets.push({ target: { kind: "position", position: id }, entity: { kind: "position", id } });
    for (const id of d.transitionIds)
      for (const reverse of [false, true])
        targets.push({ target: { kind: "transition", transition: id, reverse }, entity: { kind: "transition", id } });
    let compared = 0;
    for (const { target, entity } of targets)
      for (const mirror of [false, true]) {
        const shown = playbackFrames(db(), target, { mirror });
        for (const r of resolveDetails(db(), d, target, { mirror })) {
          const { poses, actor } = labelPoses(db(), entity, r.label);
          const stored = checkDetail(r.label, poses, actor);
          const [a, b] = r.keyframes ?? [0, shown.length - 1];
          // Stored keyframes land on the even (non-interpolated) shown frames when densified.
          const step = target.kind === "transition" && !getTransition(db(), target.transition).detailed ? 2 : 1;
          const frames: Pose[] = [];
          for (let i = a; i <= b; i += step) frames.push(shown[i] as Pose);
          expect(frames).toHaveLength(poses.length);
          const seen = checkDetail({ ...r.label, part: r.part, target: r.target }, frames, r.player);
          expect(`${entity.id} ${r.label.id} ${seen.status}`).toBe(`${entity.id} ${r.label.id} ${stored.status}`);
          compared++;
        }
      }
    expect(compared).toBeGreaterThan(300);
  });
});

describe("hand shapes", () => {
  const shapes = Object.keys(HAND_SHAPES) as HandShape[];
  const poses = [ARM_TRIANGLE, BACK, BUTTERFLY, DLR, MOUNT].map((id) => db().position(id)?.pose as Pose);
  const mountTop = () => {
    const p = db().position(MOUNT);
    if (!p) throw new Error(MOUNT);
    return p.pose[0];
  };
  const dist = (a: Readonly<Vec3>, b: Readonly<Vec3>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  it("are finite and attached to the hand, for every shape, hand and player", () => {
    for (const pose of poses)
      for (const player of pose)
        for (const side of ["left", "right"] as const) {
          const knuckles = player[side === "left" ? Joint.LeftHand : Joint.RightHand] as Vec3;
          const wrist = player[side === "left" ? Joint.LeftWrist : Joint.RightWrist] as Vec3;
          for (const shape of shapes) {
            const caps = handCapsules(player, side, shape);
            expect(caps).toHaveLength(HAND_CAPSULE_COUNT);
            for (const c of caps) {
              for (const v of [...c.a, ...c.b, c.r]) expect(Number.isFinite(v)).toBe(true);
              expect(dist(c.a, knuckles)).toBeLessThan(0.2);
              expect(dist(c.b, knuckles)).toBeLessThan(0.2);
            }
            // Finger bases at the knuckles, the thumb's at the wrist.
            for (const f of [0, 3, 6, 9]) expect(dist((caps[f] as { a: Vec3 }).a, knuckles)).toBeLessThan(0.06);
            expect(dist((caps[12] as { a: Vec3 }).a, wrist)).toBeLessThan(0.06);
          }
        }
  });

  it("curl: a fist's fingertips are closer to the palm than an open hand's", () => {
    const player = mountTop();
    const f = palmFrame(player, "right");
    const tips = (shape: HandShape) =>
      [2, 5, 8, 11].map((i) => dist((handCapsules(player, "right", shape)[i] as { b: Vec3 }).b, f.knuckles));
    const open = tips("open");
    const fist = tips("fist");
    fist.forEach((d, i) => {
      expect(d).toBeLessThan(open[i] as number);
    });
  });

  it("put the thumb on the thumb side of each hand", () => {
    const player = mountTop();
    for (const side of ["left", "right"] as const) {
      const f = palmFrame(player, side);
      const thumbBase = (handCapsules(player, side, "open")[12] as { a: Vec3 }).a;
      const pinkyBase = (handCapsules(player, side, "open")[9] as { a: Vec3 }).a;
      const along = (p: Vec3) =>
        (p[0] - f.knuckles[0]) * f.thumbward[0] +
        (p[1] - f.knuckles[1]) * f.thumbward[1] +
        (p[2] - f.knuckles[2]) * f.thumbward[2];
      expect(along(thumbBase)).toBeGreaterThan(along(pinkyBase));
    }
  });

  it("drive the overlay: labelled hands get a shape, markers sit at the contacts", () => {
    const r = resolveDetails(db(), details(), { kind: "position", position: ARM_TRIANGLE });
    const pose = playbackFrames(db(), { kind: "position", position: ARM_TRIANGLE })[0] as Pose;
    const o = detailOverlay(pose, r, null, r[0]?.label.id ?? null);
    expect(o.hands.filter((h) => h.player === 0 && h.shape === "gable")).toHaveLength(2);
    expect(o.heads).toEqual([{ player: 0, highlighted: true }]);
    expect(o.markers).toHaveLength(r.length);
    expect(o.markers.filter((m) => m.highlighted)).toHaveLength(1);
  });
});

describe("search over detail labels", () => {
  it("finds labelled items by their details", () => {
    const d = details();
    const gable = rankedSearch(db(), { text: "gable grip", details: d });
    expect(gable.positions).toContain(ARM_TRIANGLE);
    expect(rankedSearch(db(), { text: "gable grip" }).positions).not.toContain(ARM_TRIANGLE);
    const hooks = rankedSearch(db(), { text: "hooks in", details: d });
    expect(hooks.positions).toContain(BACK);
    expect(rankedSearch(db(), { text: "head on the mat side", details: d }).positions).toContain(ARM_TRIANGLE);
  });

  it("filters to items with details", () => {
    const d = details();
    const all = rankedSearch(db(), { details: d, withDetails: true });
    expect(new Set(all.positions)).toEqual(new Set(d.positionIds));
    expect(new Set(all.transitions)).toEqual(new Set(d.transitionIds));
    const kimura = rankedSearch(db(), { text: "kimura", details: d, withDetails: true });
    expect(kimura.positions.length).toBeGreaterThan(0);
    expect(kimura.positions.every((id) => d.positionIds.has(id))).toBe(true);
  });

  it("doesn't “correct” detail words", () => {
    expect(suggestCorrection(db(), "gable", details())).toBeNull();
  });
});
