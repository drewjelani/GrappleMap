import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { db, haveJson } from "../packages/data/test/db.ts";
import { buildSqlite } from "./build-sqlite.ts";

describe.skipIf(!haveJson)("build-sqlite", () => {
  it("writes every table, the tag rule and the FTS index", () => {
    const out = join(mkdtempSync(join(tmpdir(), "gm-sqlite-")), "grapplemap.sqlite");
    const d = db();
    buildSqlite(d, out);
    const s = new DatabaseSync(out, { readOnly: true });
    const one = (sql: string, ...args: (string | number)[]) => s.prepare(sql).get(...args) as Record<string, unknown>;
    expect(one("SELECT count(*) AS n FROM positions").n).toBe(725);
    expect(one("SELECT count(*) AS n FROM positions WHERE name IS NULL").n).toBe(124);
    expect(one("SELECT count(*) AS n FROM transitions").n).toBe(1485);
    expect(one("SELECT count(*) AS n FROM frames").n).toBe(d.transitions.reduce((a, t) => a + t.frames.length, 0));
    expect(one("SELECT count(*) AS n FROM tags").n).toBe(d.tags.length);
    expect(one("SELECT value FROM meta WHERE key = 'db_md5'").value).toBe(d.db_md5);
    // Poses round-trip exactly through JSON text.
    expect(JSON.parse(String(one("SELECT pose FROM frames WHERE transition_id = 5 AND frame = 1").pose))).toEqual(
      d.transitions[5]?.frames[1],
    );
    // Own vs implied transition tags.
    const own = one("SELECT count(*) AS n FROM transition_tags WHERE own = 1").n;
    expect(own).toBe(d.transitions.reduce((a, t) => a + t.tags.length, 0));
    expect(Number(one("SELECT count(*) AS n FROM transition_tags WHERE own = 0").n)).toBeGreaterThan(1000);
    // Steps view matches incoming/outgoing.
    const outgoing = d.nodes.reduce((a, n) => a + n.outgoing.length, 0);
    expect(one("SELECT count(*) AS n FROM steps").n).toBe(outgoing);
    // FTS: names and tag words.
    const hit = s.prepare("SELECT kind, id FROM search WHERE search MATCH ? ORDER BY rank").all("crossface") as {
      kind: string;
      id: number;
    }[];
    expect(hit.some((h) => h.kind === "position" && h.id === 0)).toBe(true);
    s.close();
  });
});
