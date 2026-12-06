import type { PlaybackClock } from "@grapplemap/player";
import { useEffect, useState } from "react";
import styles from "./player.module.css";

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;

export interface Playback {
  playing: boolean;
  speed: number;
  loop: boolean;
}

/**
 * Play/pause (replay at the end), a scrubber, speed and loop for a player sharing `clock`.
 * The scrubber follows the clock every animation frame; dragging it pauses and seeks.
 */
export function PlaybackControls({
  clock,
  value,
  onChange,
}: {
  clock: PlaybackClock;
  value: Playback;
  onChange: (p: Playback) => void;
}) {
  const [pos, setPos] = useState({ time: 0, duration: 0 });
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setPos((p) => (p.time === clock.time && p.duration === clock.duration ? p : { ...clock }));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [clock]);
  const ended = !value.loop && pos.duration > 0 && pos.time >= pos.duration;
  const toggle = () => {
    if (ended) {
      clock.time = 0;
      onChange({ ...value, playing: true });
    } else onChange({ ...value, playing: !value.playing });
  };
  return (
    <div className={styles.playback} data-testid="playback">
      <button type="button" onClick={toggle} aria-pressed={value.playing && !ended}>
        {ended ? "↺ Replay" : value.playing ? "❚❚ Pause" : "▶ Play"}
      </button>
      <input
        type="range"
        className={styles.scrub}
        aria-label="Position in the move"
        min={0}
        max={Math.max(pos.duration, 1)}
        step={10}
        value={Math.min(pos.time, pos.duration)}
        disabled={pos.duration === 0}
        onChange={(e) => {
          clock.time = Number(e.target.value);
          setPos({ time: clock.time, duration: clock.duration });
          if (value.playing) onChange({ ...value, playing: false });
        }}
      />
      <label>
        Speed
        <select value={value.speed} onChange={(e) => onChange({ ...value, speed: Number(e.target.value) })}>
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
      </label>
      <label>
        <input type="checkbox" checked={value.loop} onChange={(e) => onChange({ ...value, loop: e.target.checked })} />
        Loop
      </label>
    </div>
  );
}
