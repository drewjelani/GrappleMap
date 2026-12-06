import { type PositionId, redRoles, type Step, stepFrom, stepPerformer, stepTo } from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { Link } from "react-router";
import { PlayerFrame } from "../components/PlayerFrame.tsx";
import { PerformerChip, PlayingAs } from "../components/PlayingAs.tsx";
import { PositionPicker } from "../components/PositionPicker.tsx";
import { useDb } from "../db.tsx";
import { moveName, positionName, startingPoints } from "../lib/names.ts";
import { findPath } from "../lib/path.ts";
import { usePlayingAs, viewFor } from "../lib/playingAs.ts";
import { composerPath, formatPathQuery, movePath, type PathQuery, parsePathQuery, positionPath } from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

/** The path as a numbered list: each move with who does it, and where it leads. */
function PathSteps({ steps, view }: { steps: Step[]; view: PathQuery["view"] }) {
  const db = useDb();
  return (
    <ol className={page.chain} data-testid="path-steps">
      <li className={page.chainStart}>
        <i>Start:</i>{" "}
        <Link to={positionPath(stepFrom(db, steps[0] as Step).position, view)}>
          {positionName(db, stepFrom(db, steps[0] as Step).position)}
        </Link>
      </li>
      {steps.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a path never repeats a step, but keys by index are stable here
        <li key={i} className={page.chainStep}>
          <div className={page.chainHead}>
            <span>
              {i + 1}. <Link to={movePath(s, view)}>{moveName(db, s)}</Link>
            </span>
            <PerformerChip role={stepPerformer(db, s)} />
          </div>
          <div className={page.chainTo}>
            ↳ <Link to={positionPath(stepTo(db, s).position, view)}>{positionName(db, stepTo(db, s).position)}</Link>
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * The path finder (/path/?from=p_…&to=p_…): two position pickers, then the shortest sequence of
 * recorded moves between them (`shortestPath`), played as one animation, with "Open in Drills".
 */
export default function PathPage() {
  const db = useDb();
  const [q, setQ] = useQueryState(parsePathQuery, formatPathQuery);
  const [me] = usePlayingAs();
  const from = q.from && db.position(q.from) ? q.from : null;
  const to = q.to && db.position(q.to) ? q.to : null;
  const result = findPath(db, from, to);
  const set = (patch: Partial<PathQuery>) => setQ({ ...q, from, to, ...patch });
  const choose = (which: "from" | "to", id: PositionId | null) => set({ [which]: id });

  return (
    <div className={page.pathPage} data-ready="true" data-result={result.kind}>
      <h1 className={page.positionTitle}>Find a path</h1>
      <p className={page.muted}>The shortest sequence of recorded moves from one position to another.</p>
      <div className={page.pathPickers}>
        <PositionPicker db={db} label="From" value={from} onChange={(id) => choose("from", id)} testId="path-from" />
        <button
          type="button"
          className={page.swap}
          aria-label="Swap From and To"
          title="Swap From and To"
          onClick={() => set({ from: to, to: from })}
          disabled={!from && !to}
        >
          ⇅
        </button>
        <PositionPicker db={db} label="To" value={to} onChange={(id) => choose("to", id)} testId="path-to" />
      </div>

      {result.kind === "incomplete" && (
        <div className={page.pathHelp}>
          <p>Pick both positions, or start from a common one:</p>
          <ul className={page.startChips}>
            {startingPoints(db).map((s) => (
              <li key={s.position}>
                <button type="button" onClick={() => choose(from ? "to" : "from", s.position)}>
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.kind === "same" && <p role="status">From and To are the same position.</p>}
      {result.kind === "none" && (
        <div className={page.empty} role="status" data-testid="no-path">
          <p>
            No sequence of recorded moves leads from <b>{positionName(db, from as PositionId)}</b> to{" "}
            <b>{positionName(db, to as PositionId)}</b>.
          </p>
          {result.reverse ? (
            <p>
              There is a path the other way ({result.reverse.length} moves).{" "}
              <button type="button" onClick={() => set({ from: to, to: from })}>
                Show the reverse path
              </button>
            </p>
          ) : (
            <p className={page.muted}>Not the other way either: these positions aren't connected in the database.</p>
          )}
        </div>
      )}
      {result.kind === "found" && (
        <div className={page.composer}>
          <div className={page.composerStage}>
            <PlayerFrame
              view={q.view}
              onView={(v) => set({ view: v })}
              roles={redRoles(db, result.steps)}
              label={`Path of ${result.steps.length} moves, animated`}
              testId="path-player"
            >
              {(f) => (
                <GrappleMapPlayer
                  db={db}
                  steps={result.steps}
                  view={viewFor(db, { kind: "steps", steps: result.steps }, q.view, me)}
                  follow
                  {...f}
                />
              )}
            </PlayerFrame>
            <p className={page.links}>
              <Link
                to={composerPath({ kind: "steps", steps: result.steps }, q.view)}
                className={page.primaryLink}
                data-testid="open-in-drills"
              >
                Open in Drills
              </Link>
            </p>
          </div>
          <section className={page.drill} aria-label="Path">
            <h2 className={page.small}>
              {result.steps.length} {result.steps.length === 1 ? "move" : "moves"}
            </h2>
            <PlayingAs />
            <PathSteps steps={result.steps} view={q.view} />
          </section>
        </div>
      )}
    </div>
  );
}
