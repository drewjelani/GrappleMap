import {
  displayName,
  type GrappleMapDb,
  getNode,
  getTransition,
  randomPath,
  type Step,
  stepFrom,
  stepTo,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ViewControls } from "../components/ViewControls.tsx";
import { useDb } from "../db.tsx";
import {
  type Drill,
  formatComposerQuery,
  formatExplorerQuery,
  parseComposerQuery,
  positionQuery,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

type ComposerState = ReturnType<typeof parseComposerQuery>;
const format = (s: ComposerState) => (s.drill ? formatComposerQuery(s.drill, s.view) : "");

/**
 * A drill from the URL, if it refers to existing transitions / an existing position. Like the
 * legacy composer, steps that don't connect are still played (old shared links can predate
 * database changes); the page points the gaps out.
 */
function validDrill(db: GrappleMapDb, drill: Drill | null): Drill | null {
  if (!drill) return null;
  if (drill.kind === "position") return db.nodes[drill.node] ? drill : null;
  return drill.steps.every((s) => db.transitions[s.transition]) ? drill : null;
}

function Choice({
  db,
  step,
  kind,
  onClick,
}: {
  db: GrappleMapDb;
  step: Step;
  kind: "pre" | "post";
  onClick: () => void;
}) {
  const t = displayName(getTransition(db, step.transition));
  const n = displayName(getNode(db, kind === "pre" ? stepFrom(db, step).node : stepTo(db, step).node));
  return (
    <li>
      <button type="button" className={page.choice} onClick={onClick}>
        <span>{kind === "pre" ? n : t}</span>
        <span className={page.choiceSub}>↳ {kind === "pre" ? t : n}</span>
      </button>
    </li>
  );
}

export default function ComposerPage() {
  const db = useDb();
  const [state, setState] = useQueryState(parseComposerQuery, format);
  const drill = validDrill(db, state.drill);
  const view = state.view;
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [copied, setCopied] = useState(false);

  // No (valid) drill in the URL: start with a random one, like the legacy composer.
  useEffect(() => {
    if (!drill) setState({ drill: { kind: "steps", steps: randomPath(db) }, view });
  }, [drill, db, setState, view]);
  if (!drill) return null;

  const steps = drill.kind === "steps" ? drill.steps : [];
  const startNode = drill.kind === "position" ? drill.node : stepFrom(db, steps[0] as Step).node;
  const endNode = steps.length > 0 ? stepTo(db, steps[steps.length - 1] as Step).node : startNode;
  const setDrill = (d: Drill, push = true) => setState({ drill: d, view }, { push });
  const setSteps = (s: Step[], fallbackNode: number) =>
    setDrill(s.length > 0 ? { kind: "steps", steps: s } : { kind: "position", node: fallbackNode });

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copy this link", window.location.href);
    }
  };
  const nodeLink = (n: number) => (
    <Link to={`/position/${n}${positionQuery(view)}`}>{displayName(getNode(db, n))}</Link>
  );
  const explorerNodes = [
    ...new Set(steps.length > 0 ? steps.flatMap((s) => [stepFrom(db, s).node, stepTo(db, s).node]) : [startNode]),
  ];

  return (
    <div className={page.composer} data-ready="true" data-steps={formatComposerQuery(drill).slice(1)}>
      <div className={page.composerStage}>
        <div className={page.bigPlayer} data-testid="composer-player">
          {steps.length > 0 ? (
            <GrappleMapPlayer db={db} steps={steps} view={view} playing={playing} speed={speed} follow />
          ) : (
            <GrappleMapPlayer db={db} position={startNode} view={view} />
          )}
        </div>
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
          <ViewControls view={view} onChange={(v) => setState({ drill, view: v })} />
        </div>
        <div className={page.toolbar}>
          <button type="button" onClick={() => setDrill({ kind: "steps", steps: randomPath(db) })}>
            Random drill
          </button>
          <button type="button" onClick={share}>
            {copied ? "Link copied" : "Copy link"}
          </button>
          <Link to={`/explorer/${formatExplorerQuery({ nodes: explorerNodes, view })}`}>Open in explorer</Link>
        </div>
      </div>

      <section className={page.drill} aria-label="Drill">
        <h1 className={page.small}>Drill</h1>
        <ol className={page.chain} data-testid="drill-chain">
          <li className={page.chainStart}>
            <i>Start:</i> {nodeLink(startNode)}
          </li>
          {steps.map((s, i) => {
            const t = getTransition(db, s.transition);
            const removable = (i === 0 && steps.length >= 2) || i === steps.length - 1;
            const gap = i > 0 && stepFrom(db, s).node !== stepTo(db, steps[i - 1] as Step).node;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a drill may repeat a transition
              <li key={i} className={page.chainStep}>
                {gap && (
                  <p className={page.gap} role="note">
                    Gap: this step doesn't start where the previous one ends ({nodeLink(stepFrom(db, s).node)}).
                  </p>
                )}
                <div className={page.chainHead}>
                  <span>
                    {i + 1}. {displayName(t)}{" "}
                    <small className={page.muted}>
                      t{t.id}
                      {s.reverse ? " (reversed)" : ""}
                    </small>
                  </span>
                  {removable && (
                    <button
                      type="button"
                      aria-label={`Remove step ${i + 1}`}
                      onClick={() =>
                        i === steps.length - 1
                          ? setSteps(steps.slice(0, -1), stepFrom(db, s).node)
                          : setSteps(steps.slice(1), stepTo(db, s).node)
                      }
                    >
                      ×
                    </button>
                  )}
                </div>
                <div className={page.chainTo}>↳ {nodeLink(stepTo(db, s).node)}</div>
              </li>
            );
          })}
        </ol>

        <h2 className={page.small}>Append</h2>
        {getNode(db, endNode).outgoing.length === 0 ? (
          <p className={page.muted}>No transitions out of this position.</p>
        ) : (
          <ul className={page.choices} data-testid="post-choices">
            {getNode(db, endNode).outgoing.map((s) => (
              <Choice
                key={`${s.transition}${s.reverse}`}
                db={db}
                step={s}
                kind="post"
                onClick={() => setSteps([...steps, s], startNode)}
              />
            ))}
          </ul>
        )}

        <h2 className={page.small}>Prepend</h2>
        {getNode(db, startNode).incoming.length === 0 ? (
          <p className={page.muted}>No transitions into the start position.</p>
        ) : (
          <ul className={page.choices} data-testid="pre-choices">
            {getNode(db, startNode).incoming.map((s) => (
              <Choice
                key={`${s.transition}${s.reverse}`}
                db={db}
                step={s}
                kind="pre"
                onClick={() => setSteps([s, ...steps], startNode)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
