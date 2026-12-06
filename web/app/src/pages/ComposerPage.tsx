import {
  type GrappleMapDb,
  getPosition,
  type PositionId,
  randomPath,
  redRoles,
  type Step,
  stepFrom,
  stepTo,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { PerformerGroups } from "../components/PerformerGroups.tsx";
import { PlayerFrame } from "../components/PlayerFrame.tsx";
import { useDb } from "../db.tsx";
import { moveName, positionName } from "../lib/names.ts";
import {
  type ComposerQuery,
  type Drill,
  formatComposerQuery,
  formatExplorerQuery,
  movePath,
  parseComposerQuery,
  positionPath,
  resolveLegacyDrill,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

const format = (s: ComposerQuery) => (s.drill ? formatComposerQuery(s.drill, s.view) : "");

/**
 * A drill from the URL, if it refers to existing transitions / an existing position. Like the
 * legacy composer, steps that don't connect are still played (old shared links can predate
 * database changes); the page points the gaps out.
 */
function validDrill(db: GrappleMapDb, drill: Drill | null): Drill | null {
  if (!drill) return null;
  if (drill.kind === "position") return db.position(drill.position) ? drill : null;
  return drill.steps.every((s) => db.transition(s.transition)) ? drill : null;
}

/** An append (post: move, then where it leads) or prepend (pre: where from, then the move) choice. */
function Choices({
  db,
  steps,
  kind,
  onPick,
}: {
  db: GrappleMapDb;
  steps: Step[];
  kind: "pre" | "post";
  onPick: (s: Step) => void;
}) {
  return (
    <ul className={page.choices}>
      {steps.map((s) => {
        const t = moveName(db, s);
        const n = positionName(db, kind === "pre" ? stepFrom(db, s).position : stepTo(db, s).position);
        return (
          <li key={`${s.transition}${s.reverse}`}>
            <button type="button" className={page.choice} onClick={() => onPick(s)}>
              <span>{kind === "pre" ? `from ${n}` : t}</span>
              <span className={page.choiceSub}>{kind === "pre" ? `↳ ${t}` : `→ ${n}`}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function ComposerPage() {
  const db = useDb();
  const { pathname } = useLocation();
  const [state, setState] = useQueryState(parseComposerQuery, format);
  // Old index-based link ("?12,-34", "?p123"): redirect to the same drill in ids.
  const legacy = state.legacy ? resolveLegacyDrill(db, state.legacy) : null;
  const drill = state.legacy ? null : validDrill(db, state.drill);
  const view = state.view;
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [copied, setCopied] = useState(false);

  // No (valid) drill in the URL: start with a random one, like the legacy composer.
  const random = !drill && !legacy;
  useEffect(() => {
    if (random) setState({ drill: { kind: "steps", steps: randomPath(db) }, legacy: null, view });
  }, [random, db, setState, view]);
  if (legacy) return <Navigate replace to={{ pathname, search: formatComposerQuery(legacy, view) }} />;
  if (!drill) return null;

  const steps = drill.kind === "steps" ? drill.steps : [];
  const startNode = drill.kind === "position" ? drill.position : stepFrom(db, steps[0] as Step).position;
  const endNode = steps.length > 0 ? stepTo(db, steps[steps.length - 1] as Step).position : startNode;
  const setDrill = (d: Drill, push = true) => setState({ drill: d, legacy: null, view }, { push });
  const setSteps = (s: Step[], fallbackNode: PositionId) =>
    setDrill(s.length > 0 ? { kind: "steps", steps: s } : { kind: "position", position: fallbackNode });

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copy this link", window.location.href);
    }
  };
  const nodeLink = (n: PositionId) => <Link to={positionPath(n, view)}>{positionName(db, n)}</Link>;
  const explorerNodes = [
    ...new Set(
      steps.length > 0 ? steps.flatMap((s) => [stepFrom(db, s).position, stepTo(db, s).position]) : [startNode],
    ),
  ];

  return (
    <div className={page.composer} data-ready="true" data-steps={formatComposerQuery(drill).slice(1)}>
      <div className={page.composerStage}>
        <PlayerFrame
          view={view}
          onView={(v) => setState({ drill, legacy: null, view: v })}
          roles={redRoles(db, steps)}
          label={steps.length > 0 ? `Drill of ${steps.length} moves, animated` : positionName(db, startNode)}
          testId="composer-player"
        >
          {(f) =>
            steps.length > 0 ? (
              <GrappleMapPlayer db={db} steps={steps} view={view} playing={playing} speed={speed} follow {...f} />
            ) : (
              <GrappleMapPlayer db={db} position={startNode} view={view} {...f} />
            )
          }
        </PlayerFrame>
        <div className={page.toolbar}>
          <button
            type="button"
            onClick={() => setPlaying(!playing)}
            disabled={steps.length === 0}
            aria-pressed={!playing}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <label className={page.speed}>
            Speed
            <input
              type="range"
              min={0.25}
              max={2}
              step={0.25}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            />
            <output>{speed}×</output>
          </label>
        </div>
        <div className={page.toolbar}>
          <button type="button" onClick={share}>
            {copied ? "Link copied" : "Copy link"}
          </button>
          <Link to={`/explorer/${formatExplorerQuery({ positions: explorerNodes, view })}`}>Open in explorer</Link>
          <button type="button" onClick={() => setDrill({ kind: "steps", steps: randomPath(db) })}>
            Random drill
          </button>
        </div>
      </div>

      <section className={page.drill} aria-label="Drill">
        <h1 className={page.small}>Drill</h1>
        <ol className={page.chain} data-testid="drill-chain">
          <li className={page.chainStart}>
            <i>Start:</i> {nodeLink(startNode)}
          </li>
          {steps.map((s, i) => {
            const removable = (i === 0 && steps.length >= 2) || i === steps.length - 1;
            const gap = i > 0 && stepFrom(db, s).position !== stepTo(db, steps[i - 1] as Step).position;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a drill may repeat a transition
              <li key={i} className={page.chainStep}>
                {gap && (
                  <p className={page.gap} role="note">
                    Gap: this step doesn't start where the previous one ends ({nodeLink(stepFrom(db, s).position)}).
                  </p>
                )}
                <div className={page.chainHead}>
                  <span>
                    {i + 1}. <Link to={movePath(s, view)}>{moveName(db, s)}</Link>
                  </span>
                  {removable && (
                    <button
                      type="button"
                      aria-label={`Remove step ${i + 1}`}
                      onClick={() =>
                        i === steps.length - 1
                          ? setSteps(steps.slice(0, -1), stepFrom(db, s).position)
                          : setSteps(steps.slice(1), stepTo(db, s).position)
                      }
                    >
                      ×
                    </button>
                  )}
                </div>
                <div className={page.chainTo}>↳ {nodeLink(stepTo(db, s).position)}</div>
              </li>
            );
          })}
        </ol>

        <h2 className={page.small}>Add a move at the end</h2>
        <PerformerGroups
          db={db}
          steps={getPosition(db, endNode).outgoing}
          testId="post-choices"
          empty={<p className={page.muted}>No moves out of this position.</p>}
        >
          {(g) => <Choices db={db} steps={g} kind="post" onPick={(s) => setSteps([...steps, s], startNode)} />}
        </PerformerGroups>

        <h2 className={page.small}>Add a move at the start</h2>
        <PerformerGroups
          db={db}
          steps={getPosition(db, startNode).incoming}
          kind="moves"
          testId="pre-choices"
          empty={<p className={page.muted}>No moves into the start position.</p>}
        >
          {(g) => <Choices db={db} steps={g} kind="pre" onPick={(s) => setSteps([s, ...steps], startNode)} />}
        </PerformerGroups>
      </section>
    </div>
  );
}
