import { type GrappleMapDb, type PositionId, searchNamedPositions } from "@grapplemap/data";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { positionName } from "../lib/names.ts";
import styles from "./components.module.css";

/**
 * A position typeahead (ARIA combobox): type a few letters, pick from the best matches of the
 * ranked search (`searchNamedPositions`). Shows the chosen position's name; "×" clears it.
 */
export function PositionPicker({
  db,
  label,
  value,
  onChange,
  placeholder = "Type a position: mount, closed guard…",
  testId,
}: {
  db: GrappleMapDb;
  label: string;
  value: PositionId | null;
  onChange: (id: PositionId | null) => void;
  placeholder?: string;
  testId?: string;
}) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const shown = text ?? (value ? positionName(db, value) : "");
  const open = text !== null && text.trim() !== "";
  const options = useMemo(() => (open ? searchNamedPositions(db, text, 8) : []), [db, open, text]);
  const pick = (p: PositionId) => {
    setText(null);
    onChange(p);
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (options.length > 0) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      const p = options[active];
      if (p) pick(p);
    } else if (e.key === "Escape") setText(null);
  };
  return (
    <div className={styles.picker} data-testid={testId}>
      <label htmlFor={`${id}-input`} className={styles.pickerLabel}>
        {label}
      </label>
      <div className={styles.pickerRow}>
        <input
          id={`${id}-input`}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={shown}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
          }}
          onKeyDown={key}
          onBlur={() => setTimeout(() => setText(null), 150)}
        />
        {value && (
          <button type="button" aria-label={`Clear ${label}`} onClick={() => onChange(null)}>
            ×
          </button>
        )}
      </div>
      {open && (
        <div id={`${id}-list`} role="listbox" aria-label={`${label}: matches`} className={styles.options}>
          {options.length === 0 && <div className={styles.noOption}>No matching positions</div>}
          {options.map((p, i) => (
            <div
              key={p}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              className={i === active ? styles.optionActive : undefined}
              onPointerDown={(e) => {
                // Pick before the input's blur closes the list.
                e.preventDefault();
                pick(p);
              }}
            >
              {positionName(db, p)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
