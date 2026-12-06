import { describe, expect, it } from "vitest";
import {
  createDb,
  encodeCompactPose,
  ensureFrames,
  FramesNotLoadedError,
  framesUrl,
  GrappleMapFormatError,
  type GrappleMapIndexJson,
  JOINT_NAMES,
  loadGrappleMap,
  type Pose,
  parseFramesFile,
  parseGrappleMapIndex,
  requireFrames,
} from "../src/index.ts";
import { db, exported } from "./db.ts";

// A tiny hand-made index: two positions, one bidirectional transition.
const pose = (dx: number): Pose => [
  JOINT_NAMES.map((_, j) => [dx, (50 * j) / 1000, 0] as [number, number, number]),
  JOINT_NAMES.map((_, j) => [dx, (50 * j) / 1000, 1] as [number, number, number]),
];
const identity = { mirror: false, swap_players: false, angle: 0, offset: [0, 0, 0] as [number, number, number] };
const A = "p_aaaaaaaa";
const B = "p_bbbbbbbb";
const T0 = "t_00000000";
const entry = { legacy_index: null, tags: [], properties: [], references: [], notes: [] };

function fixture() {
  return {
    format: "grapplemap-index" as const,
    format_version: 2 as const,
    db_md5: "0".repeat(32),
    revision: null,
    legacy_db_md5: null,
    joints: [...JOINT_NAMES],
    tags: ["a"],
    frames: { path: "frames/{id}.{hash}.json" },
    positions: [
      {
        ...entry,
        id: A,
        legacy_index: 0,
        name: "start",
        name_lines: ["start"],
        tags: ["a"],
        line_nr: 2,
        incoming: [{ transition: T0, reverse: true }],
        outgoing: [{ transition: T0, reverse: false }],
        pose: encodeCompactPose(pose(0)),
      },
      {
        ...entry,
        id: B,
        name: null,
        name_lines: [],
        line_nr: null,
        incoming: [{ transition: T0, reverse: false }],
        outgoing: [{ transition: T0, reverse: true }],
        pose: encodeCompactPose(pose(1)),
      },
    ],
    transitions: [
      {
        ...entry,
        id: T0,
        legacy_index: 0,
        name: "move",
        name_lines: ["move"],
        properties: ["bidirectional"],
        line_nr: 8,
        detailed: false,
        bidirectional: true,
        top: false,
        bottom: false,
        from: { position: A, reorientation: identity },
        to: { position: B, reorientation: identity },
        frame_count: 2,
        frames_hash: "12345678",
      },
    ],
    some_future_field: true,
  };
}

const framesFile = {
  format: "grapplemap-frames",
  format_version: 2,
  transition: T0,
  frames: [pose(0), pose(1)].map(encodeCompactPose),
};

describe("parseGrappleMapIndex", () => {
  it("accepts a valid index (and unknown keys)", () => {
    const i = parseGrappleMapIndex(fixture());
    expect(i.positions.length).toBe(2);
    expect(i.transitions[0]?.frame_count).toBe(2);
  });

  it("accepts the real export", () => {
    expect(parseGrappleMapIndex(JSON.parse(exported().files.get("index.json") ?? "")).positions.length).toBe(725);
  });

  it("rejects the wrong format or version", () => {
    expect(() => parseGrappleMapIndex({ ...fixture(), format: "grapplemap" })).toThrow(GrappleMapFormatError);
    expect(() => parseGrappleMapIndex({ ...fixture(), format_version: 1 })).toThrow(/unsupported version/);
    expect(() => parseGrappleMapIndex(null)).toThrow(GrappleMapFormatError);
  });

  it("rejects structural errors with a path", () => {
    const f = fixture();
    if (f.positions[1]) f.positions[1].pose = "abc";
    expect(() => parseGrappleMapIndex(f)).toThrow(/\$\.positions\[1\]\.pose/);
    const g = fixture();
    if (g.transitions[0]) g.transitions[0].to.position = "p_cccccccc";
    expect(() => parseGrappleMapIndex(g)).toThrow(/unknown position id/);
    const h = fixture();
    if (h.positions[1]) h.positions[1].id = A;
    expect(() => parseGrappleMapIndex(h)).toThrow(/duplicate id/);
    const k = fixture();
    if (k.positions[0]) k.positions[0].id = "p_12";
    expect(() => parseGrappleMapIndex(k)).toThrow(/malformed id/);
  });
});

describe("createDb / loadGrappleMap: lazy frames", () => {
  it("lookups by id and legacy index", () => {
    const d = createDb(parseGrappleMapIndex(fixture()), async () => []);
    expect(d.position(A)?.name).toBe("start");
    expect(d.position(B)?.index).toBe(1);
    expect(d.legacyPosition(0)?.id).toBe(A);
    expect(d.legacyPosition(1)).toBeUndefined();
    expect(d.legacyTransition(0)?.id).toBe(T0);
    expect(d.position(A)?.pose).toStrictEqual(pose(0));
  });

  it("fetches the index first, frames on demand (once, cached), relative to the index URL", async () => {
    const requests: string[] = [];
    const fake: typeof fetch = async (input) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith("/data/v2/index.json")) return new Response(JSON.stringify(fixture()));
      if (url.endsWith(`/data/v2/frames/${T0}.12345678.json`)) return new Response(JSON.stringify(framesFile));
      return new Response("", { status: 404 });
    };
    const d = await loadGrappleMap("https://example.invalid/grapplemap/data/v2/index.json", { fetch: fake });
    expect(requests).toEqual(["https://example.invalid/grapplemap/data/v2/index.json"]);
    expect(d.loadedFrames(T0)).toBeUndefined();
    expect(() => requireFrames(d, T0)).toThrow(FramesNotLoadedError);
    const [a, b] = await Promise.all([d.frames(T0), d.frames(T0)]);
    expect(a).toBe(b);
    expect(a?.[1]).toStrictEqual(pose(1));
    await ensureFrames(d, [T0, T0]);
    expect(requests.length).toBe(2);
    expect(requireFrames(d, T0)).toBe(a);
    await expect(d.frames("t_99999999")).rejects.toThrow(RangeError);
  });

  it("a failed frames load can be retried; bad frames files are rejected", async () => {
    let fail = true;
    const d = createDb(parseGrappleMapIndex(fixture()), async (t) => {
      if (fail) throw new Error("offline");
      return parseFramesFile(framesFile, t);
    });
    await expect(d.frames(T0)).rejects.toThrow(/offline/);
    fail = false;
    expect((await d.frames(T0)).length).toBe(2);
    expect(() => parseFramesFile({ ...framesFile, transition: "t_11111111" }, { id: T0, frame_count: 2 })).toThrow(
      /transition/,
    );
    expect(() => parseFramesFile({ ...framesFile, frames: [] }, { id: T0, frame_count: 2 })).toThrow(/2 frames/);
  });

  it("reports the index's progress while streaming it", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(fixture()));
    const half = Math.floor(bytes.length / 2);
    const fake: typeof fetch = async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(bytes.slice(0, half));
            c.enqueue(bytes.slice(half));
            c.close();
          },
        }),
      );
    const seen: number[] = [];
    const d = await loadGrappleMap("https://example.invalid/x/index.json", {
      fetch: fake,
      onProgress: (n) => seen.push(n),
    });
    expect(seen).toEqual([half, bytes.length]);
    expect(d.position(A)?.name).toBe("start");
  });

  it("index load errors surface", async () => {
    const missing: typeof fetch = async () => new Response("", { status: 404 });
    await expect(loadGrappleMap("https://example.invalid/x/index.json", { fetch: missing })).rejects.toThrow(/404/);
  });

  it("framesUrl", () => {
    expect(
      String(framesUrl("https://h/g/data/v2/index.json", "frames/{id}.{hash}.json", { id: T0, frames_hash: "ab" })),
    ).toBe(`https://h/g/data/v2/frames/${T0}.ab.json`);
  });
});

describe("the exported frames files", () => {
  it("decode to the database's frames, one file per transition", () => {
    const { index, files } = exported();
    const d = db();
    const sample = index.transitions.filter((_, i) => i % 97 === 0);
    for (const t of sample) {
      const text = files.get(`frames/${t.id}.${t.frames_hash}.json`);
      if (!text) throw new Error(`no frames file for ${t.id}`);
      expect(parseFramesFile(JSON.parse(text), t)).toStrictEqual(d.loadedFrames(t.id));
    }
    expect([...files.keys()].filter((k) => k.startsWith("frames/")).length).toBe(1485);
  });

  it("index has the documented shape", () => {
    const { index } = exported();
    const idx: GrappleMapIndexJson = index;
    expect(idx.format_version).toBe(2);
    expect(idx.legacy_db_md5).toBe(idx.db_md5);
    const p0 = idx.positions[0];
    expect(p0?.name).toBe("side ctrl w/ near open elbow and crossface");
    expect(p0?.name_lines).toEqual(["side ctrl w/", "near open elbow", "and crossface"]);
    expect(idx.positions.every((p) => p.name_lines.every((l) => !l.includes("\\n")))).toBe(true);
    const withRefs = idx.transitions.filter((t) => t.references.length > 0);
    expect(withRefs.length).toBeGreaterThan(500);
    expect(idx.transitions.every((t) => t.notes.every((n) => !n.startsWith("ref:") && !n.startsWith("tags:")))).toBe(
      true,
    );
    expect(idx.transitions.filter((t) => t.top).length).toBeGreaterThan(100);
  });
});
