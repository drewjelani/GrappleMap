import styles from "./components.module.css";

/** Previous / page select / next. Hidden when everything fits on one page. */
export function Pager({
  page,
  count,
  pageSize,
  onChange,
  label,
}: {
  page: number;
  count: number;
  pageSize: number;
  onChange: (page: number) => void;
  label: string;
}) {
  const pages = Math.ceil(count / pageSize);
  if (pages <= 1) return null;
  return (
    <nav className={styles.pager} aria-label={`${label} pages`}>
      <button type="button" disabled={page === 0} onClick={() => onChange(page - 1)} aria-label="Previous page">
        ‹ Prev
      </button>
      <select aria-label={`${label} page`} value={page} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: pages }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: pages are positional
          <option key={i} value={i}>
            Page {i + 1} of {pages}
          </option>
        ))}
      </select>
      <button type="button" disabled={page >= pages - 1} onClick={() => onChange(page + 1)} aria-label="Next page">
        Next ›
      </button>
    </nav>
  );
}
