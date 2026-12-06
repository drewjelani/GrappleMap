import {
  type GrappleMapDb,
  getPosition,
  type PositionId,
  randomPath,
  redRoles,
  roleAfter,
  type Step,
  stepFrom,
  stepKeyframeStarts,
  stepPerformer,
  stepTo,
  type View,
} from "@grapplemap/data";
import { GrappleMapPlayer, type PlaybackClock } from "@grapplemap/player";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { PerformerGroups } from "../components/PerformerGroups.tsx";
import { PlayerFrame } from "../components/PlayerFrame.tsx";
import { PerformerChip, PlayingAs } from "../components/PlayingAs.tsx";
import { PositionPicker } from "../components/PositionPicker.tsx";
import { useDb } from "../db.tsx";
import { currentStep, stepTimeRange } from "../lib/drill.ts";
import { moveName, positionName, startingPoints } from "../lib/names.ts";
import { usePlayingAs, viewFor } from "../lib/playingAs.ts";
import {
  type ComposerQuery,
  composerPath,
  type Drill,
  formatComposerQuery,
  movePath,
  parseComposerQuery,
  positionPath,
  resolveLegacyDrill,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

const format = (s: ComposerQuery) => (s.drill ? formatComposerQuery(s.drill, s.view) : "");

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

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

/** The empty Drills page: start from a position (picker or common ones), or "Surprise me". */
function StartOptions({ db, view }: { db: GrappleMapDb; view: View }) {
  const navigate = useNavigate();
  const start = (p: PositionId | null) => {
    if (p) navigate(composerPath({ kind: "position", position: p }, view));
  };
  return (
    <section className={page.picker} data-ready="true" data-testid="drill-start">
      <h1 className={page.positionTitle}>Drills</h1>
      <p>
        A drill is a chain of moves that plays as one animation. Start from a position, add moves, then share the link.
      </p>
      <PositionPicker db={db} label="Start from a position" value={null} onChange={start} testId="drill-start-picker" />
      <ul className={page.startChips} aria-label="Common starting positions">
        {startingPoints(db).map((s) => (
          <li key={s.position}>
            <Link to={composerPath({ kind: "position", position: s.position }, view)}>{s.label}</Link>
          </li>
        ))}
      </ul>
      <p>
        <button
          type="button"
          onClick={() => navigate(composerPath({ kind: "steps", steps: randomPath(db) }, view))}
          data-testid="surprise-me"
        >
          Surprise me
        </button>{" "}
        <span className={page.muted}>(a random drill)</span>
      </p>
    </section>
  );
}

/** The step playing on `clock` (polled every animation frame); while `loop` is a step, keeps playback inside it. */
function useCurrentStep(clock: PlaybackClock, starts: readonly number[], count: number, loop: number | null): number {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      if (loop !== null && count > 1) {
        const [a, b] = stepTimeRange(starts, count, loop);
        if (clock.time < a - 1 || clock.time >= b) clock.time = a;
      }
      setCurrent(currentStep(starts, count, clock.time));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [clock, starts, count, loop]);
  return current;
}

/** Share the page: the Web Share sheet on phones, else copy the link. */
async function shareLink(title: string): Promise<"shared" | "copied" | "failed"> {
  const url = window.location.href;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (coarse && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url });
      return "shared";
    } catch {
      // cancelled or not allowed: fall back to copying
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    window.prompt("Copy this link", url);
    return "failed";
  }
}

export default function ComposerPage() {
  const db = useDb();
  const { pathname } = useLocation();
  const [state, setState] = useQueryState(parseComposerQuery, format);
  const [me] = usePlayingAs();
  // Old index-based link ("?12,-34", "?p123"): redirect to the same drill in ids.
  const legacy = state.legacy ? resolveLegacyDrill(db, state.legacy) : null;
  const drill = state.legacy ? null : validDrill(db, state.drill);
  const view = state.view;
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [speed, setSpeed] = useState(1);
  const [loopStep, setLoopStep] = useState<number | null>(null);
  const [shared, setShared] = useState<string | null>(null);
  const clock = useRef<PlaybackClock>({ time: 0, duration: 0 }).current;
  const steps = drill?.kind === "steps" ? drill.steps : [];
  const stepsKey = drill?.kind === "steps" ? formatComposerQuery(drill) : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stepsKey` captures the steps' content
  const bounds = useMemo(() => stepKeyframeStarts(db, steps), [db, stepsKey]);
  const current = useCurrentStep(clock, bounds.starts, bounds.count, loopStep);
  // A different drill: stop looping a step.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the drill changes
  useEffect(() => setLoopStep(null), [stepsKey]);

  if (legacy) return <Navigate replace to={{ pathname, search: formatComposerQuery(legacy, view) }} />;
  if (!drill) return <StartOptions db={db} view={view} />;

  const startNode = drill.kind === "position" ? drill.position : stepFrom(db, steps[0] as Step).position;
  const endNode = steps.length > 0 ? stepTo(db, steps[steps.length - 1] as Step).position : startNode;
  const setDrill = (d: Drill, push = true) => setState({ drill: d, legacy: null, view }, { push });
  const setSteps = (s: Step[], fallbackNode: PositionId) =>
    setDrill(s.length > 0 ? { kind: "steps", steps: s } : { kind: "position", position: fallbackNode });
  const seek = (i: number) => {
    if (steps.length === 0) return;
    const k = Math.min(Math.max(i, 0), steps.length - 1);
    clock.time = stepTimeRange(bounds.starts, bounds.count, k)[0];
    if (loopStep !== null) setLoopStep(k);
  };
  const share = async () => {
    const r = await shareLink(`GrappleMap drill: ${steps.map((s) => moveName(db, s)).join(", ")}`);
    setShared(r === "shared" ? "Shared" : r === "copied" ? "Link copied" : null);
    setTimeout(() => setShared(null), 1500);
  };
  const nodeLink = (n: PositionId) => <Link to={positionPath(n, view)}>{positionName(db, n)}</Link>;
  const target =
    steps.length > 0 ? ({ kind: "steps", steps } as const) : ({ kind: "position", position: startNode } as const);
  const shown = viewFor(db, target, view, me);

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
              <GrappleMapPlayer
                db={db}
                steps={steps}
                view={shown}
                playing={playing}
                speed={speed}
                clock={clock}
                follow
                {...f}
              />
            ) : (
              <GrappleMapPlayer db={db} position={startNode} view={shown} {...f} />
            )
          }
        </PlayerFrame>
        {steps.length > 0 && (
          <div className={page.toolbar} data-testid="drill-controls">
            <button type="button" onClick={() => seek(current - 1)} disabled={current === 0}>
              ⏮ Prev step
            </button>
            <button type="button" onClick={() => setPlaying(!playing)} aria-pressed={!playing}>
              {playing ? "❚❚ Pause" : "▶ Play"}
            </button>
            <button type="button" onClick={() => seek(current + 1)} disabled={current >= steps.length - 1}>
              Next step ⏭
            </button>
            <label>
              <input
                type="checkbox"
                checked={loopStep !== null}
                onChange={(e) => setLoopStep(e.target.checked ? current : null)}
              />{" "}
              Loop this step
            </label>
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
        )}
        <div className={page.toolbar}>
          <button type="button" onClick={share} disabled={steps.length === 0}>
            {shared ?? "Share"}
          </button>
          <Link to="/composer/">New drill</Link>
        </div>
      </div>

      <section className={page.drill} aria-label="Drill">
        <h1 className={page.small}>Drill</h1>
        <PlayingAs />
        <ol className={page.chain} data-testid="drill-chain">
          <li className={page.chainStart}>
            <i>Start:</i> {nodeLink(startNode)}
          </li>
          {steps.map((s, i) => {
            const removable = (i === 0 && steps.length >= 2) || i === steps.length - 1;
            const gap = i > 0 && stepFrom(db, s).position !== stepTo(db, steps[i - 1] as Step).position;
            const now = i === current;
            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: a drill may repeat a transition
                key={i}
                className={now ? `${page.chainStep} ${page.chainNow}` : page.chainStep}
                aria-current={now ? "step" : undefined}
                data-step={i}
              >
                {gap && (
                  <p className={page.gap} role="note">
                    Gap: this step doesn't start where the previous one ends ({nodeLink(stepFrom(db, s).position)}).
                  </p>
                )}
                <div className={page.chainHead}>
                  <span>
                    <button
                      type="button"
                      className={page.stepJump}
                      aria-label={`Play from step ${i + 1}`}
                      onClick={() => seek(i)}
                    >
                      {i + 1}
                    </button>{" "}
                    <Link to={movePath(s, view)}>{moveName(db, s)}</Link> <PerformerChip role={stepPerformer(db, s)} />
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
          me={me && roleAfter(db, steps, me)}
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
