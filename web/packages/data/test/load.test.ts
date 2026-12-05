import { describe, expect, it } from "vitest";
import { GrappleMapFormatError, JOINT_NAMES, loadGrappleMap, type Pose, parseGrappleMap } from "../src/index.ts";

// A tiny hand-made document: two nodes, one bidirectional transition.
const pose = (dx: number): Pose => [
  JOINT_NAMES.map((_, j) => [dx, 0.05 * j, 0] as [number, number, number]),
  JOINT_NAMES.map((_, j) => [dx, 0.05 * j, 1] as [number, number, number]),
];
const identity = { mirror: false, swap_players: false, angle: 0, offset: [0, 0, 0] };

function fixture() {
  return {
    format: "grapplemap",
    format_version: 1,
    db_md5: "0".repeat(32),
    joints: [...JOINT_NAMES],
    tags: ["a"],
    nodes: [
      {
        id: 0,
        name: "start",
        description: ["start", "tags: a"],
        tags: ["a"],
        properties: [],
        line_nr: 2,
        incoming: [{ transition: 0, reverse: true }],
        outgoing: [{ transition: 0, reverse: false }],
        pose: pose(0),
      },
      {
        id: 1,
        name: null,
        description: [],
        tags: [],
        properties: [],
        line_nr: null,
        incoming: [{ transition: 0, reverse: false }],
        outgoing: [{ transition: 0, reverse: true }],
        pose: pose(1),
      },
    ],
    transitions: [
      {
        id: 0,
        name: "move",
        description: ["move", "properties: bidirectional"],
        tags: [],
        properties: ["bidirectional"],
        detailed: false,
        bidirectional: true,
        line_nr: 8,
        from: { node: 0, reorientation: identity },
        to: { node: 1, reorientation: identity },
        frames: [pose(0), pose(1)],
      },
    ],
    some_future_field: true,
  };
}

describe("parseGrappleMap", () => {
  it("accepts a valid document (and unknown keys)", () => {
    const db = parseGrappleMap(fixture());
    expect(db.nodes.length).toBe(2);
    expect(db.transitions[0]?.frames.length).toBe(2);
  });

  it("rejects the wrong format or version", () => {
    expect(() => parseGrappleMap({ ...fixture(), format: "x" })).toThrow(GrappleMapFormatError);
    expect(() => parseGrappleMap({ ...fixture(), format_version: 2 })).toThrow(/unsupported version/);
    expect(() => parseGrappleMap(null)).toThrow(GrappleMapFormatError);
  });

  it("rejects structural errors with a path", () => {
    const f = fixture();
    f.nodes[1]?.pose[0].pop();
    expect(() => parseGrappleMap(f)).toThrow(/\$\.nodes\[1\]\.pose\[0\]/);
    const g = fixture();
    if (g.transitions[0]) g.transitions[0].to.node = 5;
    expect(() => parseGrappleMap(g)).toThrow(/out of range/);
    const h = fixture();
    if (h.nodes[0]) h.nodes[0].id = 7;
    expect(() => parseGrappleMap(h)).toThrow(/\.id/);
  });

  it("loadGrappleMap fetches and validates", async () => {
    const fake: typeof fetch = async () => new Response(JSON.stringify(fixture()));
    const db = await loadGrappleMap("https://example.invalid/grapplemap.json", { fetch: fake });
    expect(db.nodes[1]?.name).toBeNull();
    const missing: typeof fetch = async () => new Response("", { status: 404 });
    await expect(loadGrappleMap("https://example.invalid/x", { fetch: missing })).rejects.toThrow(/404/);
  });
});
