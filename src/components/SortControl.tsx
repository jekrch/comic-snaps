import type { SortMode } from "../utils/sorting";
import { SORT_OPTIONS, isEmbeddingMode } from "../utils/sorting";
import { useState } from "react";
import { HelpCircle, GitGraph, Eye, ScanEye } from "lucide-react";
import SortMenu from "./SortMenu";
import { MatchSortHelp } from "./VisualSearch";

interface SortControlProps {
  activeSort: SortMode;
  onSort: (mode: SortMode) => void;
  /** A visual search is running, so there's a match to sort by. Without one
   *  the Match sort is listed but greyed, with a "?" that says how to get it. */
  matchAvailable?: boolean;
  onInfoOpen?: () => void;
  /** Open the view options (what the cards show beyond the art). */
  onViewOptions?: () => void;
  /** Some view option is on — marked like the active sort. */
  viewOptionsOn?: boolean;
}

const footerButton = `
  w-full text-right px-3 py-2
  font-display text-[11px] tracking-wider uppercase
  transition-colors duration-100
  cursor-pointer
  text-ink-muted hover:text-ink
`;

export default function SortControl({
  activeSort,
  onSort,
  matchAvailable = false,
  onInfoOpen,
  onViewOptions,
  viewOptionsOn,
}: SortControlProps) {
  const [matchHelp, setMatchHelp] = useState(false);
  return (
    <>
    <SortMenu
      headerLabel={
        activeSort === "newest" || activeSort === "oldest"
          ? activeSort.toUpperCase()
          : `BY ${activeSort.toUpperCase()}`
      }
      options={SORT_OPTIONS}
      active={activeSort}
      onSelect={onSort}
      isDisabled={(value) => value === "match" && !matchAvailable}
      renderBadge={(value) =>
        value === "match" ? (
          matchAvailable ? (
            <ScanEye size={10} className="opacity-40 flex-shrink-0" />
          ) : (
            <button
              type="button"
              onClick={() => setMatchHelp(true)}
              aria-label="How to sort by match"
              title="How to sort by match"
              className="flex items-center text-ink-muted hover:text-ink cursor-pointer transition-colors duration-100"
            >
              <HelpCircle size={11} className="flex-shrink-0" />
            </button>
          )
        ) : isEmbeddingMode(value) ? (
          <GitGraph size={10} className="opacity-40 flex-shrink-0" />
        ) : null
      }
      footer={
        onInfoOpen || onViewOptions
          ? (close: () => void) => (
              <>
                {onViewOptions && (
                  <button
                    onClick={() => {
                      close();
                      onViewOptions();
                    }}
                    className={footerButton}
                  >
                    <span className="flex items-center justify-end gap-1.5">
                      {viewOptionsOn && (
                        <span className="inline-block w-1 h-1 rounded-full bg-rust-ink flex-shrink-0" />
                      )}
                      <Eye size={11} className="opacity-60" />
                      view options
                    </span>
                  </button>
                )}
                {onInfoOpen && (
                  <button onClick={onInfoOpen} className={footerButton}>
                    <span className="flex items-center justify-end gap-1.5">
                      <HelpCircle size={11} className="opacity-60" />
                      huh?
                    </span>
                  </button>
                )}
              </>
            )
          : null
      }
    />
    {matchHelp && <MatchSortHelp onClose={() => setMatchHelp(false)} />}
    </>
  );
}
