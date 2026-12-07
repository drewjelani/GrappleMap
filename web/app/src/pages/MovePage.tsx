import {
  type GrappleMapDb,
  isConnectedPath,
  isTransitionId,
  keyframeTime,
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
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import styles from "../components/components.module.css";
import { DetailsList } from "../components/DetailsList.tsx";
import { PerformerGroups } from "../components/PerformerGroups.tsx";
import { type Playback, PlaybackControls } from "../components/PlaybackControls.tsx";
import { PlayerFrame } from "../components/PlayerFrame.tsx";
import { PlayingAs } from "../components/PlayingAs.tsx";
import { useDb } from "../db.tsx";
import { humanizeTag, moveName, positionName, roleLabel } from "../lib/names.ts";
import { usePlayingAs, viewFor } from "../lib/playingAs.ts";
import { rememberRecent } from "../lib/recent.ts";
import {
  composerPath,
  formatMoveQuery,
  formatSearchQuery,
  movePath,
  parseMoveQuery,
  positionPath,
} from "../lib/urls.ts";
import { useDetailView } from "../lib/useDetailView.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import NotFound from "./NotFound.tsx";
import page from "./pages.module.css";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** "What next": the moves out of the destination, each to its own move page (carrying the drill). */
function WhatNext({ db, step, drill, view }: { db: GrappleMapDb; step: Step; drill: Step[]; view: View }) {
  const [me] = usePlayingAs();
  const to = stepTo(db, step).position;
  const outgoing = db.position(to)?.outgoing ?? [];
  return (
    <section aria-label="What next" className={page.transitionList}>
      <h2>
        What next from <Link to={positionPath(to, view)}>{positionName(db, to)}</Link>
      </h2>
      <PerformerGroups
        db={db}
        steps={outgoing}
        testId="what-next"
        me={me && roleAfter(db, [step], me)}
        empty={<p className={page.muted}>No recorded moves from there.</p>}
      >
        {(steps) => (
          <ul className={page.choices}>
            {steps.map((s) => (
              <li key={`${s.transition}${s.reverse}`}>
                <Link className={page.choice} to={movePath(s, view, [...drill, step])}>
                  <span>{moveName(db, s)}</span>
                  <span className={page.choiceSub}>→ {positionName(db, stepTo(db, s).position)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PerformerGroups>
    </section>
  );
}

export default function MovePage() {
  const db = useDb();
  const raw = useParams().id ?? "";
  const [query, setQuery] = useQueryState(parseMoveQuery, formatMoveQuery);
  const clock = useRef<PlaybackClock>({ time: 0, duration: 0 }).current;
  const [playback, setPlayback] = useState<Playback>(() => ({ playing: !reducedMotion(), speed: 1, loop: true }));
  const [me] = usePlayingAs();
  const t = isTransitionId(raw) ? db.transition(raw) : undefined;
  const reverse = query.reverse;
  useEffect(() => {
    if (t) rememberRecent({ kind: "move", id: t.id, reverse });
  }, [t, reverse]);
  const detail = useDetailView(
    db,
    t ? { kind: "transition", transition: t.id, reverse } : { kind: "steps", steps: [] },
    query.view.mirror,
  );
  if (!t) return <NotFound />;
  const step: Step = { transition: t.id, reverse: query.reverse };
  const { view } = query;
  const from = stepFrom(db, step).position;
  const to = stepTo(db, step).position;
  const performer = stepPerformer(db, step);
  // The drill this move continues (from a "What next" link); only if it really leads here.
  const drill =
    query.drill.every((s) => db.transition(s.transition)) && isConnectedPath(db, [...query.drill, step])
      ? query.drill
      : [];
  const name = moveName(db, step);
  const searchTag = (tag: string) =>
    `/${formatSearchQuery({ tags: [{ tag, include: true }], text: "", view, positionPage: 0, transitionPage: 0 })}`;

  return (
    <article className={page.move} data-ready="true" data-move={`${step.reverse ? "-" : ""}${t.id}`}>
      <header>
        <h1 className={page.positionTitle}>{name}</h1>
        <p className={page.fromTo}>
          <Link to={positionPath(from, view)}>{positionName(db, from)}</Link>
          <span> → </span>
          <Link to={positionPath(to, view)}>{positionName(db, to)}</Link>
        </p>
      </header>

      <div className={page.positionMain}>
        <div>
          <PlayerFrame
            view={view}
            onView={(v) => setQuery({ ...query, view: v })}
            roles={redRoles(db, [step])}
            label={`${name}, animated`}
            testId="move-player"
          >
            {(f) => (
              <GrappleMapPlayer
                db={db}
                transition={step.transition}
                reverse={step.reverse}
                view={viewFor(db, { kind: "transition", transition: step.transition, reverse: step.reverse }, view, me)}
                playing={playback.playing}
                speed={playback.speed}
                loop={playback.loop}
                clock={clock}
                details={detail.details}
                highlightDetail={detail.highlight}
                detailMarkers={detail.markers}
                {...f}
              />
            )}
          </PlayerFrame>
          <PlaybackControls clock={clock} value={playback} onChange={setPlayback} />
          <DetailsList
            labels={detail.labels}
            highlight={detail.highlight}
            pinned={detail.pinned}
            onHover={detail.setHover}
            onPin={(d) => {
              detail.setPinned(d?.label.id ?? null);
              // Show the label: pause in the middle of its keyframes.
              if (d?.keyframes) {
                clock.time = keyframeTime((d.keyframes[0] + d.keyframes[1]) / 2);
                setPlayback((p) => ({ ...p, playing: false }));
              }
            }}
            markers={detail.markers}
            onMarkers={detail.setMarkers}
            keyframeCount={stepKeyframeStarts(db, [step]).count}
          />
        </div>
        <aside className={page.positionInfo}>
          <p data-testid="performer">
            {performer ? (
              <>
                Done by{" "}
                <b>
                  <span className={performer === "top" ? styles.redDot : styles.blueDot} aria-hidden="true" />{" "}
                  {roleLabel(performer)}
                </b>{" "}
                ({performer === "top" ? "red" : "blue"} at the start)
              </>
            ) : (
              <span className={page.muted}>Not marked as a top or bottom move.</span>
            )}
          </p>
          <PlayingAs />
          <p className={page.links}>
            <Link to={composerPath({ kind: "steps", steps: [...drill, step] }, view)} className={page.primaryLink}>
              {drill.length > 0 ? `Add to drill (${drill.length + 1} moves)` : "Start a drill with this move"}
            </Link>
            <Link to={positionPath(to, view)}>Go to {positionName(db, to)}</Link>
          </p>
          {t.tags.length > 0 && (
            <div>
              <h2 className={page.small}>Tags</h2>
              <ul className={styles.chips} aria-label="Tags">
                {t.tags.map((tag) => (
                  <li key={tag}>
                    <Link className={styles.tagLink} to={searchTag(tag)}>
                      {humanizeTag(tag)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {t.notes.length > 0 && (
            <div className={page.notes}>
              {t.notes.map((l, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed text
                <p key={i}>{l}</p>
              ))}
            </div>
          )}
          {t.references.length > 0 && (
            <div>
              <h2 className={page.small}>References</h2>
              <ul className={page.refs}>
                {t.references.map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed text
                  <li key={i}>{r.url ? <a href={r.url}>{r.text}</a> : r.text}</li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <WhatNext db={db} step={step} drill={drill} view={view} />
    </article>
  );
}
