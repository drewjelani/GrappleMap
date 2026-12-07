// Applying a person's review decisions (`node scripts/details.ts apply-review`, doc/details-format.md
// "Review"): to labels in data/details.json (stage 1 drafts and anything else) and to proposals
// in a review file (stage 2, `ReviewItem[]`).
//
//   approve → status "reviewed" + `review` (by, date, note?); a proposal is merged into
//             details.json; corroborating citations from the review file are added to `evidence`
//   drop    → removed (from details.json, and from the review file)
//   edit    → stays (or goes back to) "draft", the note in `review.note`, for a later revision
//
// Idempotent: applying the same decisions twice changes nothing the second time (a label that
// is already in the decided state keeps its review date).

import {
  DETAILS_FORMAT_VERSION,
  type DetailEvidence,
  type DetailLabel,
  type DetailReview,
  type DetailsFileJson,
} from "../../packages/data/src/index.ts";
import { mergeEvidence, orderLabel, type ReviewItem } from "./stage2.ts";

export type Verdict = "approve" | "drop" | "edit";
export interface Decision {
  verdict: Verdict;
  note?: string;
}
export type Decisions = Record<string, Decision>;

const LABEL_ID_RE = /^l_[0-9a-hjkmnp-tv-z]{8}$/;

export function parseDecisions(v: unknown): Decisions {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("decisions: expected an object");
  const out: Decisions = {};
  for (const [id, d] of Object.entries(v)) {
    if (!LABEL_ID_RE.test(id)) throw new Error(`decisions: malformed label id ${JSON.stringify(id)}`);
    if (typeof d !== "object" || d === null) throw new Error(`decisions.${id}: expected an object`);
    const { verdict, note, ...rest } = d as Record<string, unknown>;
    if (Object.keys(rest).length > 0) throw new Error(`decisions.${id}: unknown field ${Object.keys(rest)[0]}`);
    if (verdict !== "approve" && verdict !== "drop" && verdict !== "edit")
      throw new Error(`decisions.${id}.verdict: expected approve, drop or edit`);
    if (note !== undefined && (typeof note !== "string" || note.trim() === ""))
      throw new Error(`decisions.${id}.note: expected a non-empty string`);
    if (verdict === "edit" && note === undefined) throw new Error(`decisions.${id}: an edit needs a note`);
    out[id] = note === undefined ? { verdict } : { verdict, note: note.trim() };
  }
  return out;
}

export interface ReviewReport {
  approved: string[];
  dropped: string[];
  edited: string[];
  /** Already in the decided state. */
  unchanged: string[];
}

type Section = "positions" | "transitions";
const SECTIONS: readonly Section[] = ["positions", "transitions"];

function sameJson(a: DetailLabel, b: DetailLabel): boolean {
  return JSON.stringify(orderLabel(a)) === JSON.stringify(orderLabel(b));
}

function review(by: string, date: string, note: string | undefined): DetailReview {
  return note === undefined ? { by, date } : { by, date, note };
}

/**
 * Apply `decisions` to `details` (and to the `proposals` review file, if given). Returns new
 * objects; the inputs are not modified. Throws on an unknown label id or an impossible decision
 * (approving a machine proposal), before changing anything.
 */
export function applyReview(
  details: DetailsFileJson,
  decisions: Decisions,
  proposals: ReviewItem[] | null,
  who: { by: string; date: string },
): { details: DetailsFileJson; proposals: ReviewItem[] | null; report: ReviewReport } {
  const d: DetailsFileJson = structuredClone(details);
  d.format_version = DETAILS_FORMAT_VERSION;
  const props: ReviewItem[] | null = proposals ? structuredClone(proposals) : null;
  const report: ReviewReport = { approved: [], dropped: [], edited: [], unchanged: [] };

  const inDetails = (id: string): { section: Section; gid: string; index: number } | null => {
    for (const section of SECTIONS)
      for (const [gid, ls] of Object.entries(d[section] as Record<string, DetailLabel[]>)) {
        const index = ls.findIndex((l) => l.id === id);
        if (index >= 0) return { section, gid, index };
      }
    return null;
  };
  const inProposals = (id: string): { item: ReviewItem; index: number } | null => {
    for (const item of props ?? []) {
      const index = item.labels.findIndex((l) => l.id === id);
      if (index >= 0) return { item, index };
    }
    return null;
  };
  const corroboration = (id: string): DetailEvidence[] => {
    let ev: DetailEvidence[] = [];
    for (const item of props ?? [])
      for (const c of item.corroborates) if (c.label_id === id) ev = mergeEvidence(ev, c.evidence);
    return ev;
  };

  // A drop of a label that is already gone is a no-op (idempotence); anything else must exist.
  const missing = Object.keys(decisions).filter(
    (id) => !inDetails(id) && !inProposals(id) && decisions[id]?.verdict !== "drop",
  );
  if (missing.length > 0) throw new Error(`no label ${missing.join(", ")} in details.json or the review file`);
  for (const [id, dec] of Object.entries(decisions)) {
    const at = inDetails(id);
    const label = at ? d[at.section][at.gid]?.[at.index] : inProposals(id)?.item.labels[inProposals(id)?.index ?? 0];
    if (dec.verdict === "approve" && label?.source.kind === "posecode")
      throw new Error(`${id}: a machine proposal can't be approved in place (copy it as a user label)`);
  }

  for (const [id, dec] of Object.entries(decisions)) {
    const at = inDetails(id);
    const prop = inProposals(id);
    const bucket = (r: keyof ReviewReport) => report[r].push(id);

    if (dec.verdict === "drop") {
      let changed = false;
      if (at) {
        const ls = d[at.section][at.gid] as DetailLabel[];
        ls.splice(at.index, 1);
        if (ls.length === 0) delete d[at.section][at.gid];
        changed = true;
      }
      if (prop) {
        prop.item.labels.splice(prop.index, 1);
        changed = true;
      }
      bucket(changed ? "dropped" : "unchanged");
      continue;
    }

    if (dec.verdict === "approve") {
      if (at) {
        const ls = d[at.section][at.gid] as DetailLabel[];
        const old = ls[at.index] as DetailLabel;
        const evidence = mergeEvidence(old.evidence ?? [], [
          ...corroboration(id),
          ...(prop ? (prop.item.labels[prop.index]?.evidence ?? []) : []),
        ]);
        const next: DetailLabel = {
          ...old,
          status: "reviewed",
          review:
            old.status === "reviewed" && old.review && old.review.note === dec.note
              ? old.review
              : review(who.by, who.date, dec.note),
          ...(evidence.length > 0 ? { evidence } : {}),
        };
        if (sameJson(next, old)) bucket("unchanged");
        else {
          ls[at.index] = orderLabel(next);
          bucket("approved");
        }
      } else if (prop) {
        const p = prop.item.labels[prop.index] as DetailLabel;
        const next: DetailLabel = { ...p, status: "reviewed", review: review(who.by, who.date, dec.note) };
        const section: Section = prop.item.kind === "position" ? "positions" : "transitions";
        const map = d[section] as Record<string, DetailLabel[]>;
        map[prop.item.gid] = [...(map[prop.item.gid] ?? []), orderLabel(next)];
        bucket("approved");
      }
      continue;
    }

    // edit: stays a draft, with the note
    const edit = (l: DetailLabel): DetailLabel => ({
      ...l,
      status: "draft",
      review: l.review?.note === dec.note && l.status === "draft" ? l.review : review(who.by, who.date, dec.note),
    });
    let changed = false;
    if (at) {
      const ls = d[at.section][at.gid] as DetailLabel[];
      const old = ls[at.index] as DetailLabel;
      const next = edit(old);
      if (!sameJson(next, old)) {
        ls[at.index] = orderLabel(next);
        changed = true;
      }
    } else if (prop) {
      const old = prop.item.labels[prop.index] as DetailLabel;
      const next = edit(old);
      if (!sameJson(next, old)) {
        prop.item.labels[prop.index] = orderLabel(next);
        changed = true;
      }
    }
    bucket(changed ? "edited" : "unchanged");
  }
  return { details: d, proposals: props, report };
}
