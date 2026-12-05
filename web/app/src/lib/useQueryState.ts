import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router";

/**
 * Page state kept in the URL query (so every view is shareable), with custom parse/format
 * functions for the legacy formats. `set` replaces the history entry unless `push` is set.
 */
export function useQueryState<T>(
  parse: (search: string) => T,
  format: (state: T) => string,
): [T, (next: T, options?: { push?: boolean }) => void] {
  const { search, pathname } = useLocation();
  const navigate = useNavigate();
  const state = useMemo(() => parse(search), [parse, search]);
  const set = useCallback(
    (next: T, options?: { push?: boolean }) => {
      navigate({ pathname, search: format(next) }, { replace: !options?.push, preventScrollReset: true });
    },
    [navigate, pathname, format],
  );
  return [state, set];
}
