// Build grapplemap.sqlite from grapplemap.json (modernization plan 4.1). Schema: doc/sqlite-format.md.
//
//   node scripts/build-sqlite.ts [--json <grapplemap.json>] [--out <grapplemap.sqlite>]
//
// Defaults: --json $GM_JSON or <repo>/out/grapplemap.json, --out grapplemap.sqlite.
// Uses node:sqlite (Node 24+), which ships with FTS5.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  displayName,
  effectiveTransitionTags,
  type GrappleMapDb,
  parseGrappleMap,
} from "../packages/data/src/index.ts";

export const SQLITE_SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE positions (
  id           INTEGER PRIMARY KEY,       -- grapplemap.json nodes[i].id
  name         TEXT,                      -- raw name with literal \\n markers; NULL = unnamed node
  display_name TEXT NOT NULL,             -- \\n markers replaced by spaces; 'p<id>' if unnamed
  description  TEXT NOT NULL,             -- raw description lines joined with newline characters
  line_nr      INTEGER,
  pose         TEXT NOT NULL              -- JSON [player][joint][xyz]
);

CREATE TABLE transitions (
  id                 INTEGER PRIMARY KEY,
  name               TEXT NOT NULL,
  display_name       TEXT NOT NULL,
  description        TEXT NOT NULL,
  line_nr            INTEGER NOT NULL,
  detailed           INTEGER NOT NULL,    -- 0/1
  bidirectional      INTEGER NOT NULL,    -- 0/1
  from_position      INTEGER NOT NULL REFERENCES positions(id),
  to_position        INTEGER NOT NULL REFERENCES positions(id),
  from_reorientation TEXT NOT NULL,       -- JSON {mirror, swap_players, angle, offset}
  to_reorientation   TEXT NOT NULL,
  frame_count        INTEGER NOT NULL
);
CREATE INDEX transitions_from ON transitions(from_position);
CREATE INDEX transitions_to ON transitions(to_position);

CREATE TABLE frames (
  transition_id INTEGER NOT NULL REFERENCES transitions(id),
  frame         INTEGER NOT NULL,         -- 0-based keyframe index
  pose          TEXT NOT NULL,            -- JSON [player][joint][xyz]
  PRIMARY KEY (transition_id, frame)
) WITHOUT ROWID;

CREATE TABLE tags (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE position_tags (
  position_id INTEGER NOT NULL REFERENCES positions(id),
  tag_id      INTEGER NOT NULL REFERENCES tags(id),
  PRIMARY KEY (position_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX position_tags_tag ON position_tags(tag_id);

CREATE TABLE transition_tags (
  transition_id INTEGER NOT NULL REFERENCES transitions(id),
  tag_id        INTEGER NOT NULL REFERENCES tags(id),
  own           INTEGER NOT NULL,         -- 1: on the transition's own tags: line; 0: only implied
                                          --    (both endpoint positions have it: the search rule)
  PRIMARY KEY (transition_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX transition_tags_tag ON transition_tags(tag_id);

CREATE TABLE position_properties (
  position_id INTEGER NOT NULL REFERENCES positions(id),
  property    TEXT NOT NULL,
  PRIMARY KEY (position_id, property)
) WITHOUT ROWID;

CREATE TABLE transition_properties (
  transition_id INTEGER NOT NULL REFERENCES transitions(id),
  property      TEXT NOT NULL,            -- e.g. top, bottom, detailed, bidirectional
  PRIMARY KEY (transition_id, property)
) WITHOUT ROWID;

-- Ways through each position (grapplemap.json incoming/outgoing): every transition forwards,
-- and bidirectional ones also reversed.
CREATE VIEW steps AS
  SELECT id AS transition_id, 0 AS reverse, from_position, to_position FROM transitions
  UNION ALL
  SELECT id, 1, to_position, from_position FROM transitions WHERE bidirectional = 1;

-- Full-text search over names, descriptions and tags (tags with _ split into words, so
-- 'side' matches side_control). kind is 'position' or 'transition'; id is the row id there.
CREATE VIRTUAL TABLE search USING fts5(
  kind UNINDEXED,
  id UNINDEXED,
  name,
  description,
  tags,
  tokenize = 'unicode61'
);
`;

export function buildSqlite(db: GrappleMapDb, outPath: string): void {
  if (existsSync(outPath)) rmSync(outPath);
  const s = new DatabaseSync(outPath);
  s.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;");
  s.exec(SCHEMA);
  s.exec("BEGIN");

  const meta = s.prepare("INSERT INTO meta VALUES (?, ?)");
  meta.run("format", "grapplemap-sqlite");
  meta.run("schema_version", String(SQLITE_SCHEMA_VERSION));
  meta.run("json_format_version", String(db.format_version));
  meta.run("db_md5", db.db_md5);

  const tagIds = new Map<string, number>();
  const insTag = s.prepare("INSERT INTO tags (id, name) VALUES (?, ?)");
  db.tags.forEach((t, i) => {
    tagIds.set(t, i + 1);
    insTag.run(i + 1, t);
  });
  const tagId = (t: string): number => {
    const id = tagIds.get(t);
    if (id === undefined) throw new Error(`tag ${t} missing from top-level tags`);
    return id;
  };

  const insPos = s.prepare("INSERT INTO positions VALUES (?, ?, ?, ?, ?, ?)");
  const insPosTag = s.prepare("INSERT INTO position_tags VALUES (?, ?)");
  const insPosProp = s.prepare("INSERT INTO position_properties VALUES (?, ?)");
  const insSearch = s.prepare("INSERT INTO search VALUES (?, ?, ?, ?, ?)");
  for (const n of db.nodes) {
    const desc = n.description.join("\n");
    insPos.run(n.id, n.name, displayName(n), desc, n.line_nr, JSON.stringify(n.pose));
    for (const t of n.tags) insPosTag.run(n.id, tagId(t));
    for (const p of n.properties) insPosProp.run(n.id, p);
    insSearch.run("position", n.id, displayName(n), desc, n.tags.join(" ").replaceAll("_", " "));
  }

  const insTr = s.prepare("INSERT INTO transitions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insFrame = s.prepare("INSERT INTO frames VALUES (?, ?, ?)");
  const insTrTag = s.prepare("INSERT INTO transition_tags VALUES (?, ?, ?)");
  const insTrProp = s.prepare("INSERT INTO transition_properties VALUES (?, ?)");
  for (const t of db.transitions) {
    const desc = t.description.join("\n");
    insTr.run(
      t.id,
      t.name,
      displayName(t),
      desc,
      t.line_nr,
      t.detailed ? 1 : 0,
      t.bidirectional ? 1 : 0,
      t.from.node,
      t.to.node,
      JSON.stringify(t.from.reorientation),
      JSON.stringify(t.to.reorientation),
      t.frames.length,
    );
    t.frames.forEach((f, i) => {
      insFrame.run(t.id, i, JSON.stringify(f));
    });
    const tags = effectiveTransitionTags(db, t);
    for (const tag of tags) insTrTag.run(t.id, tagId(tag), t.tags.includes(tag) ? 1 : 0);
    for (const p of t.properties) insTrProp.run(t.id, p);
    insSearch.run("transition", t.id, displayName(t), desc, tags.join(" ").replaceAll("_", " "));
  }

  s.exec("COMMIT");
  s.exec("INSERT INTO search(search) VALUES ('optimize'); VACUUM; ANALYZE;");
  s.close();
}

function main(): void {
  const { values } = parseArgs({
    options: { json: { type: "string" }, out: { type: "string", default: "grapplemap.sqlite" } },
  });
  const jsonPath =
    values.json ?? process.env.GM_JSON ?? fileURLToPath(new URL("../../out/grapplemap.json", import.meta.url));
  const db = parseGrappleMap(JSON.parse(readFileSync(jsonPath, "utf8")));
  buildSqlite(db, values.out);

  // Sanity check the result.
  const s = new DatabaseSync(values.out, { readOnly: true });
  const count = (sql: string) => (s.prepare(sql).get() as { n: number }).n;
  const positions = count("SELECT count(*) AS n FROM positions");
  const transitions = count("SELECT count(*) AS n FROM transitions");
  const frames = count("SELECT count(*) AS n FROM frames");
  const hits = count("SELECT count(*) AS n FROM search WHERE search MATCH 'side'");
  s.close();
  if (positions !== db.nodes.length || transitions !== db.transitions.length || hits === 0)
    throw new Error("sqlite sanity check failed");
  console.log(
    `${values.out}: ${positions} positions, ${transitions} transitions, ${frames} frames, FTS 'side': ${hits} hits`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
