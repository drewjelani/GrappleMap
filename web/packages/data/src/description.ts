// Normalizing GrappleMap.txt description lines into the export's fields: name (display text and
// lines), tags, properties, references and the remaining notes.

import { wordsInDescription } from "./decode.ts";
import type { Reference } from "./types.ts";

export interface NormalizedDescription {
  /** null when there is no description (unnamed positions). */
  name: string | null;
  name_lines: string[];
  tags: string[];
  properties: string[];
  references: Reference[];
  notes: string[];
}

const URL_RE = /https?:\/\/\S+/;

/** Parse one reference line (`ref: <source> @ <locator>`, or a bare URL line). */
export function parseReference(line: string): Reference {
  const text = line.startsWith("ref:") ? line.slice(4).trim() : line.trim();
  const at = text.indexOf(" @ ");
  const url = URL_RE.exec(text)?.[0] ?? null;
  return {
    text,
    source: at === -1 ? text : text.slice(0, at).trim(),
    locator: at === -1 ? null : text.slice(at + 3).trim() || null,
    url,
  };
}

function isReferenceLine(line: string): boolean {
  return line.startsWith("ref:") || /^https?:\/\//.test(line);
}

/**
 * Split raw description lines (line 0 is the name; the database writes deliberate line breaks in
 * names as a literal backslash + "n") into the export's normalized fields.
 */
export function normalizeDescription(description: readonly string[]): NormalizedDescription {
  const first = description[0];
  const name_lines =
    first === undefined
      ? []
      : first
          .split("\\n")
          .map((l) => l.trim())
          .filter((l) => l !== "");
  const references: Reference[] = [];
  const notes: string[] = [];
  for (const line of description.slice(1)) {
    if (line.startsWith("tags:") || line.startsWith("properties:") || line.trim() === "") continue;
    if (isReferenceLine(line)) references.push(parseReference(line));
    else notes.push(line);
  }
  return {
    name: first === undefined ? null : name_lines.join(" "),
    name_lines,
    tags: wordsInDescription(description, "tags:"),
    properties: wordsInDescription(description, "properties:"),
    references,
    notes,
  };
}
