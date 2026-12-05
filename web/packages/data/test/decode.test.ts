import { describe, expect, it } from "vitest";
import {
  decodePose,
  encodeDatabaseText,
  encodePose,
  parseDatabaseText,
  readSequences,
  wordsInDescription,
} from "../src/index.ts";
import { db, dbText, haveJson } from "./db.ts";

describe("decodePose", () => {
  it("decodes the documented example (first pose, player 0 left toe)", () => {
    const text = dbText();
    const first = readSequences(text)[0];
    expect(first?.poses[0]?.[0][0]).toEqual([0.658, 0.026, -0.594]);
  });

  it("round-trips through encodePose", () => {
    const text = dbText();
    const start = text.indexOf("\n    ") + 1;
    const pose = decodePose(text, start);
    expect(decodePose(encodePose(pose))).toEqual(pose);
    expect(encodePose(pose)).toBe(text.slice(start, start + encodePose(pose).length));
  });

  it("rejects non-base62 characters", () => {
    expect(() => decodePose("    !".padEnd(300, "a"))).toThrow(/base 62/);
  });
});

describe("readSequences", () => {
  it("re-encodes GrappleMap.txt byte for byte", () => {
    const text = dbText();
    expect(encodeDatabaseText(readSequences(text))).toBe(text);
  });
});

describe.skipIf(!haveJson)("parity with grapplemap-tojson", () => {
  it("named nodes match the file's single-pose records exactly", () => {
    const { positions } = parseDatabaseText(dbText());
    const d = db();
    const named = d.nodes.filter((n) => n.name !== null);
    expect(positions.length).toBe(named.length);
    expect(positions.length).toBe(601);
    positions.forEach((p, i) => {
      const n = d.nodes[i];
      expect(n?.name).toBe(p.description[0]);
      expect(n?.description).toEqual(p.description);
      expect(n?.line_nr).toBe(p.line_nr);
      expect(n?.tags).toEqual(wordsInDescription(p.description, "tags:"));
      expect(n?.properties).toEqual(wordsInDescription(p.description, "properties:"));
      // toStrictEqual on numbers is exact (Object.is), not within a tolerance.
      expect(n?.pose).toStrictEqual(p.poses[0]);
    });
  });

  it("transitions match the file's multi-pose records exactly (all frames)", () => {
    const { transitions } = parseDatabaseText(dbText());
    const d = db();
    expect(transitions.length).toBe(d.transitions.length);
    expect(transitions.length).toBe(1485);
    let frames = 0;
    transitions.forEach((s, i) => {
      const t = d.transitions[i];
      expect(t?.description).toEqual(s.description);
      expect(t?.name).toBe(s.description[0]);
      expect(t?.line_nr).toBe(s.line_nr);
      expect(t?.detailed).toBe(s.detailed);
      expect(t?.bidirectional).toBe(s.bidirectional);
      expect(t?.tags).toEqual(wordsInDescription(s.description, "tags:"));
      expect(t?.properties).toEqual(wordsInDescription(s.description, "properties:"));
      expect(t?.frames).toStrictEqual(s.poses);
      frames += s.poses.length;
    });
    expect(frames).toBeGreaterThan(7000);
  });
});
