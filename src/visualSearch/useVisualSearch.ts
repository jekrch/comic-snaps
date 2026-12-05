import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  fetchScores,
  getState,
  needsScoring,
  peekScores,
  subscribe,
  warmUp,
  type VisualSearchState,
} from "./client";
import { normalizeQuery, type VisualScores } from "./scoring";

/** The visual-search state, shared by both search boxes and the gallery. */
export function useVisualSearch(): VisualSearchState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/**
 * A query's visual matches: the scores once they're in hand, null if the
 * query couldn't be scored, undefined if it hasn't been yet (or visual search
 * is off or still loading). Either of the last two reads as word search.
 *
 * Scores the query when it needs it, after `delayMs` without a change, so a
 * field that reports every keystroke doesn't send every partial word through
 * the model. On, but with the model not yet started, a query starts it.
 */
export function useVisualScores(query: string, delayMs = 0): VisualScores | null | undefined {
  const { enabled, status, version } = useVisualSearch();
  const hasQuery = normalizeQuery(query) !== "";

  // `version` is what tells the memo and the effect a query has been scored.
  const peek = useMemo(() => peekScores(query), [query, enabled, status, version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (enabled && status === "idle" && hasQuery) warmUp();
  }, [enabled, status, hasQuery]);

  useEffect(() => {
    if (!needsScoring(query)) return;
    if (delayMs <= 0) {
      void fetchScores(query);
      return;
    }
    const timer = window.setTimeout(() => void fetchScores(query), delayMs);
    return () => window.clearTimeout(timer);
  }, [query, delayMs, enabled, status, version]);

  return peek;
}
