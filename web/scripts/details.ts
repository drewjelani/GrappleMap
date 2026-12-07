// Detail labels (doc/details-format.md) from the command line:
//
//   node scripts/details.ts check [--details data/details.json]
//       Validate data/details.json against the repository's database and pose-check every label.
//       Exit status 1 on invalid files or contradictions (unless overridden by
//       `pose_check_override`).
//   node scripts/details.ts propose <p_id | t_id[@keyframe]> ...
//       Candidate labels from posecodes for positions or transition keyframes (default: the last).
//       Printed as JSON for a reviewer; never written to details.json.
//   node scripts/details.ts items [--out items.json]
//       The named positions and all transitions (ids, names, tags, endpoints, labelled or not), for
//       labelling pipelines.
//   node scripts/details.ts stage2 <candidates.json> --out <review.json>
//       Stage 2: pose-check claims extracted from instructional narration, resolve sides and
//       keyframes from the geometry, dedupe against details.json, write a review file (an array of
//       review items) and print a report. Never writes details.json.
//   node scripts/details.ts apply-review <decisions.json> [<review.json>] [--by name] [--date YYYY-MM-DD]
//       Apply review decisions ({ "l_…": { "verdict": "approve" | "drop" | "edit", "note"? } }) to
//       details.json (and the review file): approve → reviewed (proposals merged in), drop →
//       removed, edit → draft with the note. Idempotent. Validates and pose-checks before writing.

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  checkDetails,
  checkDetailsAgainstDb,
  createDetails,
  describeDetail,
  type Pose,
  parseDetailsFile,
  proposeDetails,
  type Role,
} from "../packages/data/src/index.ts";
import { itemsList, readDetailsFile } from "./lib/items.ts";
import { exportRepo, repoDb } from "./lib/memory.ts";
import { DEFAULT_DETAILS } from "./lib/repo.ts";
import { applyReview, parseDecisions } from "./lib/review.ts";
import { checkCandidates, parseCandidates, type ReviewItem } from "./lib/stage2.ts";

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path: string, v: unknown) => writeFileSync(path, `${JSON.stringify(v, null, 2)}\n`);

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    details: { type: "string", default: DEFAULT_DETAILS },
    out: { type: "string" },
    by: { type: "string", default: "reviewer" },
    date: { type: "string" },
  },
});
const [command, ...args] = positionals;

if (command === "check") {
  const r = exportRepo({ details: values.details });
  const checks = r.detailChecks;
  const bad = checks.filter((c) => c.result.status === "contradiction" && !c.overridden);
  const kept = checks.filter((c) => c.result.status === "contradiction" && c.overridden);
  for (const c of [...bad, ...kept]) {
    const failed = c.result.checks.filter((x) => !x.pass).map((x) => `${x.name}: ${x.detail}`);
    const tag = c.overridden ? "overridden" : "CONTRADICTION";
    console.log(`${tag} ${c.entity} ${c.label.id} "${describeDetail(c.label)}": ${failed.join("; ")}`);
    if (c.overridden) console.log(`  reason: ${c.label.pose_check_override}`);
  }
  const m = r.manifest.details;
  console.log(
    `${m?.labels ?? 0} labels on ${m?.positions ?? 0} positions and ${m?.transitions ?? 0} transitions: ` +
      `${bad.length} contradicted, ${kept.length} overridden, ` +
      `${checks.filter((c) => c.result.status === "unchecked").length} unchecked`,
  );
  process.exitCode = bad.length > 0 ? 1 : 0;
} else if (command === "propose" && args.length > 0) {
  const db = repoDb();
  for (const arg of args) {
    const [id = "", at] = arg.split("@");
    let pose: Pose;
    let roles: [Role, Role] = ["top", "bottom"];
    const p = db.position(id);
    const t = db.transition(id);
    if (p) pose = p.pose;
    else if (t) {
      const frames = db.loadedFrames(t.id) ?? [];
      const k = at === undefined ? frames.length - 1 : Number(at);
      const f = frames[k];
      if (!f) throw new Error(`${id} has no keyframe ${at}`);
      pose = f;
      // Players as stored; roles as in the transition's `from` position.
      if (t.from.reorientation.swap_players) roles = ["bottom", "top"];
    } else throw new Error(`no position or transition ${id}`);
    const proposals = proposeDetails(pose, roles);
    console.log(`# ${arg}: ${proposals.length} candidates (posecode proposals: review before use)`);
    for (const x of proposals) console.log(`# ${describeDetail({ ...x, id: "l_00000000" })}`);
    console.log(JSON.stringify(proposals, null, 2));
  }
} else if (command === "items") {
  const out = itemsList(repoDb(), readDetailsFile(values.details));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(out, null, 1)}\n`);
  else console.log(JSON.stringify(out, null, 1));
} else if (command === "stage2" && args[0] && values.out) {
  const db = repoDb();
  const { review, report } = checkCandidates(db, readDetailsFile(values.details), parseCandidates(readJson(args[0])));
  writeJson(values.out, review);
  writeJson(values.out.replace(/\.json$/, ".report.json"), report);
  const labels = review.reduce((n, r) => n + r.labels.length, 0);
  console.log(
    `${report.items} items, ${report.claims} claims → ${labels} proposed labels on ${review.length} items; ` +
      `${report.corroboratedLabels} existing labels corroborated (${report.corroboratedByClaims} by claims); ` +
      `${report.contradicted.length} dropped by the pose check, ${report.invalid.length} invalid, ` +
      `${report.merged} merged; sides resolved from the pose: ${report.sidesResolved}; aligned to keyframes: ${report.aligned}`,
  );
  console.log(`wrote ${values.out}`);
} else if (command === "apply-review" && args[0]) {
  const decisions = parseDecisions(readJson(args[0]));
  const proposalsPath = args[1];
  const proposals = proposalsPath ? (readJson(proposalsPath) as ReviewItem[]) : null;
  const date = values.date ?? new Date().toISOString().slice(0, 10);
  const r = applyReview(readDetailsFile(values.details), decisions, proposals, { by: values.by, date });
  // Validate and pose-check the result before writing anything.
  const file = parseDetailsFile(JSON.parse(JSON.stringify(r.details)));
  const db = repoDb();
  const problems = checkDetailsAgainstDb(file, db);
  const touched = new Set([...r.report.approved, ...r.report.edited]);
  const bad = checkDetails(db, createDetails(file)).filter(
    (c) => touched.has(c.label.id) && c.result.status === "contradiction" && !c.overridden,
  );
  for (const p of problems) console.error(`invalid: ${p}`);
  for (const c of bad)
    console.error(
      `CONTRADICTION ${c.entity} ${c.label.id} "${describeDetail(c.label)}": ` +
        c.result.checks
          .filter((x) => !x.pass)
          .map((x) => `${x.name}: ${x.detail}`)
          .join("; "),
    );
  if (problems.length > 0 || bad.length > 0) {
    console.error("nothing written (add pose_check_override to a label to keep it against the pose)");
    process.exitCode = 1;
  } else {
    const { approved, dropped, edited, unchanged } = r.report;
    if (approved.length + dropped.length + edited.length > 0) {
      writeJson(values.details, r.details);
      if (proposalsPath && r.proposals) writeJson(proposalsPath, r.proposals);
    }
    console.log(
      `${approved.length} approved, ${dropped.length} dropped, ${edited.length} edited, ${unchanged.length} unchanged`,
    );
  }
} else {
  console.error(
    "usage: node scripts/details.ts check | propose <p_id | t_id[@keyframe]> ... | items [--out f] |\n" +
      "       stage2 <candidates.json> --out <review.json> | apply-review <decisions.json> [<review.json>]",
  );
  process.exitCode = 2;
}
