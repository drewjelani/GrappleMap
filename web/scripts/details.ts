// Detail labels (doc/details-format.md) from the command line:
//
//   node scripts/details.ts check [--details data/details.json]
//       Validate data/details.json against the repository's database and pose-check every label.
//       Exit status 1 on invalid files or contradictions (unless overridden by
//       `pose_check_override`).
//   node scripts/details.ts propose <p_id | t_id[@keyframe]> ...
//       Candidate labels from posecodes for positions or transition keyframes (default: the last).
//       Printed as JSON for a reviewer; never written to details.json.

import { parseArgs } from "node:util";
import { describeDetail, type Pose, proposeDetails, type Role } from "../packages/data/src/index.ts";
import { exportRepo, repoDb } from "./lib/memory.ts";
import { DEFAULT_DETAILS } from "./lib/repo.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { details: { type: "string", default: DEFAULT_DETAILS } },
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
} else {
  console.error("usage: node scripts/details.ts check | propose <p_id | t_id[@keyframe]> ...");
  process.exitCode = 2;
}
