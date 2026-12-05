import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import type { Panel } from "../types";
import type { Filters, FilterSetKey } from "../utils/filtering";
import { hasActiveFilters, activeFilterCount, computeFacets, EMPTY_FILTERS } from "../utils/filtering";
import { comparePersonNames } from "../utils/names";
import { titleSortKey } from "../utils/seriesSorting";
import { ageBinOrder, formatAgeBin } from "../utils/artistAge";
import FacetSection from "./FacetSection";
import DecadeLabel from "./DecadeLabel";
import { ChevronDown, Search, X, XCircle } from "lucide-react";
import VizLaunchButton from "./viz/VizLaunchButton";
import ViewControl from "./ViewControl";
import type { GalleryView } from "./ViewControl";
import type { ViewOptions } from "../hooks/useViewOptions";
import { useVisualScores } from "../visualSearch/useVisualSearch";
import { VisualSearchNote, VisualSearchToggle, useSearchPlaceholder } from "./VisualSearch";
import { warmUp } from "../visualSearch/client";

/** The expanded body's collapse, shared by the transition below and by the
 *  handover in the view plate — the two have to agree. */
const CLOSE_MS = 200;

interface FilterControlProps {
  panels: Panel[];
  filters: Filters;
  onFiltersChange: (filters: Filters) => void;
  onLaunchViz?: () => void;
  /** Nothing survives the current filters, so there is no run to start. */
  vizDisabled?: boolean;
  /** The wall/shelf switch rides at the bottom of the list (§5.1). */
  view?: GalleryView;
  onViewChange?: (view: GalleryView) => void;
  /** The wall's card labels. Given, the owner and age switches ride at the
   *  top of the OWNERSHIP and ARTIST'S AGE sections they correspond to. */
  viewOptions?: ViewOptions;
  onViewOptionsChange?: (next: ViewOptions) => void;
}

export default function FilterControl({
  panels,
  filters,
  onFiltersChange,
  onLaunchViz,
  vizDisabled,
  view,
  onViewChange,
  viewOptions,
  onViewOptionsChange,
}: FilterControlProps) {
  const [open, setOpen] = useState(false);
  const searchPlaceholder = useSearchPlaceholder("title, artist, tags…");

  // Opening the card is the hint a search may be coming (see SearchPalette).
  useEffect(() => {
    if (open) warmUp();
  }, [open]);
  /** A view switch waiting for the list to finish closing (see below). */
  const handoverRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (handoverRef.current !== null) window.clearTimeout(handoverRef.current);
    },
    []
  );
  // This field reports every keystroke, so the model waits for a pause.
  const visualScores = useVisualScores(filters.searchQuery, 300) ?? undefined;
  const active = hasActiveFilters(filters);
  const count = activeFilterCount(filters);

  const { decadeCounts, tagCounts, artistCounts, coloristCounts, lettererCounts, creditCounts, seriesCounts, publisherCounts, ownershipCounts, ageCounts } = useMemo(
    () => computeFacets(panels, filters, visualScores),
    [panels, filters, visualScores]
  );

  const decadeItems = useMemo(
    () =>
      Array.from(decadeCounts.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([label, c]) => ({ label, count: c })),
    [decadeCounts]
  );

  const tagItems = useMemo(
    () =>
      Array.from(tagCounts.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([label, c]) => ({ label, count: c })),
    [tagCounts]
  );

  const artistItems = useMemo(
    () =>
      Array.from(artistCounts.entries())
        .sort((a, b) => comparePersonNames(a[0], b[0]))
        .map(([label, c]) => ({ label, count: c })),
    [artistCounts]
  );

  const coloristItems = useMemo(
    () =>
      Array.from(coloristCounts.entries())
        .sort((a, b) => comparePersonNames(a[0], b[0]))
        .map(([label, c]) => ({ label, count: c })),
    [coloristCounts]
  );

  const lettererItems = useMemo(
    () =>
      Array.from(lettererCounts.entries())
        .sort((a, b) => comparePersonNames(a[0], b[0]))
        .map(([label, c]) => ({ label, count: c })),
    [lettererCounts]
  );

  const creditItems = useMemo(
    () =>
      Array.from(creditCounts.entries())
        .sort((a, b) => comparePersonNames(a[0], b[0]))
        .map(([label, c]) => ({ label, count: c })),
    [creditCounts]
  );

  const seriesItems = useMemo(
    () =>
      Array.from(seriesCounts.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([label, c]) => ({ label, count: c })),
    [seriesCounts]
  );

  // Which names are imprints, and whose. Read off every panel rather than the
  // filtered set, so an imprint still files under its parent when the parent
  // itself has been filtered down to nothing.
  const imprintParent = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of panels) {
      if (p.imprint && p.publisher) map.set(p.imprint, p.publisher);
    }
    return map;
  }, [panels]);

  // Publishers by name, each followed by its own imprints.
  const publisherItems = useMemo(() => {
    const byName = (a: string, b: string) =>
      titleSortKey(a).localeCompare(titleSortKey(b), undefined, { sensitivity: "base" });
    const parents = [...publisherCounts.keys()].filter((n) => !imprintParent.has(n)).sort(byName);
    const imprints = [...publisherCounts.keys()].filter((n) => imprintParent.has(n)).sort(byName);
    const items: { label: string; count: number }[] = [];
    const placed = new Set<string>();
    for (const parent of parents) {
      items.push({ label: parent, count: publisherCounts.get(parent) ?? 0 });
      for (const imprint of imprints) {
        if (imprintParent.get(imprint) !== parent) continue;
        items.push({ label: imprint, count: publisherCounts.get(imprint) ?? 0 });
        placed.add(imprint);
      }
    }
    // An imprint whose parent has no count of its own under the filters.
    for (const imprint of imprints) {
      if (!placed.has(imprint)) items.push({ label: imprint, count: publisherCounts.get(imprint) ?? 0 });
    }
    return items;
  }, [publisherCounts, imprintParent]);

  // Which names in the ownership facet are top owners, and the type each
  // files under. Read off every panel, like `imprintParent`.
  const ownerType = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of panels) {
      if (p.owner && p.ownership) map.set(p.owner, p.ownership);
    }
    return map;
  }, [panels]);

  // Biggest first: a handful of kinds, where how much of the wall each
  // holds is the interesting part. Each type is followed by the top owners
  // under it, biggest first too.
  const ownershipItems = useMemo(() => {
    const bySize = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0]);
    const entries = Array.from(ownershipCounts.entries());
    const types = entries.filter(([n]) => !ownerType.has(n)).sort(bySize);
    const owners = entries.filter(([n]) => ownerType.has(n)).sort(bySize);
    const items: { label: string; count: number }[] = [];
    const placed = new Set<string>();
    for (const [type, c] of types) {
      items.push({ label: type, count: c });
      for (const [owner, oc] of owners) {
        if (ownerType.get(owner) !== type) continue;
        items.push({ label: owner, count: oc });
        placed.add(owner);
      }
    }
    for (const [owner, oc] of owners) {
      if (!placed.has(owner)) items.push({ label: owner, count: oc });
    }
    return items;
  }, [ownershipCounts, ownerType]);

  const ageItems = useMemo(
    () =>
      Array.from(ageCounts.entries())
        .sort((a, b) => ageBinOrder(a[0]) - ageBinOrder(b[0]))
        .map(([label, c]) => ({ label, count: c })),
    [ageCounts]
  );

  const toggleInSet = useCallback(
    (key: FilterSetKey, value: string) => {
      const next = new Set(filters[key]);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      onFiltersChange({ ...filters, [key]: next });
    },
    [filters, onFiltersChange]
  );

  const viewSwitch = (key: "owner" | "age", label: string) =>
    viewOptions && onViewOptionsChange
      ? { label, on: viewOptions[key], onChange: (on: boolean) => onViewOptionsChange({ ...viewOptions, [key]: on }) }
      : undefined;

  const clearAll = useCallback(() => {
    onFiltersChange(EMPTY_FILTERS);
  }, [onFiltersChange]);

  return (
    <div className="filter-control panel-item overflow-hidden select-none">
      {/* header row */}
      <div className="flex items-stretch">
        <button
          onClick={() => setOpen((prev) => !prev)}
          className="
            flex-1 min-w-0 flex items-center
            px-3 py-2.5
            transition-colors duration-150
            cursor-pointer
          "
        >
          <span className="flex items-center gap-1.5">
            <span className="font-display text-[11px] tracking-wider text-white/80 uppercase">
              FILTER
            </span>
            {active && (
              <span className="font-display text-[9px] text-surface bg-accent rounded-full w-3.5 h-3.5 flex items-center justify-center leading-none">
                {count}
              </span>
            )}
            <ChevronDown
              size={14}
              className={`text-ink-faint transition-transform duration-200 ${
                open ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>
        {/* Clear lives in the header, open or closed, so selecting the first
            filter never pushes the list down. Open, it carries a label. */}
        {active && (
          <button
            type="button"
            aria-label={`Clear ${count} ${count === 1 ? "filter" : "filters"}`}
            title="Clear filters"
            onClick={() => {
              clearAll();
              setOpen(false);
            }}
            className="
              shrink-0 flex items-center gap-1.5 px-3
              font-display text-[10px] tracking-wider uppercase
              text-ink-muted hover:text-rust-ink
              transition-colors duration-100
              cursor-pointer
            "
          >
            {open && <span>CLEAR</span>}
            <XCircle size={13} />
          </button>
        )}
      </div>

      {/* expanded body */}
      <div
        style={{
          display: "grid",
          gridTemplateRows: open ? "1fr" : "0fr",
          transition: `grid-template-rows ${CLOSE_MS}ms ease-out`,
        }}
      >
        <div className="overflow-hidden">
          <div>
            {/* free text across every field a panel carries */}
            <div className="px-3 pt-2 pb-2">
              <div className="filter-search-box flex items-center gap-2 px-2 py-1.5 rounded-sm bg-surface-raised/60 ring-1 ring-inset ring-ink-faint/15 focus-within:ring-accent/40 transition-colors">
                <Search size={12} strokeWidth={1.5} className="text-ink-muted shrink-0" />
                <input
                  type="text"
                  inputMode="search"
                  placeholder={searchPlaceholder}
                  value={filters.searchQuery}
                  onChange={(e) => onFiltersChange({ ...filters, searchQuery: e.target.value })}
                  className="filter-search-input flex-1 min-w-0 bg-transparent text-ink placeholder:text-ink-faint outline-none"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
                {filters.searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => onFiltersChange({ ...filters, searchQuery: "" })}
                    className="flex items-center justify-center h-4 w-4 rounded text-ink-muted hover:text-ink hover:bg-white/5 transition-colors shrink-0 cursor-pointer"
                  >
                    <X size={11} strokeWidth={1.5} />
                  </button>
                )}
                <VisualSearchToggle size={12} className="-my-1 -mr-1" />
              </div>
              <VisualSearchNote className="mt-2" />
            </div>

            <FacetSection
              title="DECADE"
              items={decadeItems}
              selected={filters.decades}
              onToggle={(v) => toggleInSet("decades", v)}
              renderLabel={(label) => <DecadeLabel decade={label} />}
            />
            <FacetSection
              title="SERIES"
              items={seriesItems}
              selected={filters.series}
              onToggle={(v) => toggleInSet("series", v)}
            />
            <FacetSection
              title="PUBLISHER"
              items={publisherItems}
              selected={filters.publishers}
              onToggle={(v) => toggleInSet("publishers", v)}
              renderLabel={(label) =>
                imprintParent.has(label) ? (
                  <>
                    <span aria-hidden className="mr-1 text-ink-faint">↳</span>
                    {label}
                  </>
                ) : (
                  label
                )
              }
            />
            <FacetSection
              title="OWNERSHIP"
              items={ownershipItems}
              selected={filters.ownership}
              onToggle={(v) => toggleInSet("ownership", v)}
              viewSwitch={viewSwitch("owner", "Show on cards")}
              renderLabel={(label) =>
                ownerType.has(label) ? (
                  <>
                    <span aria-hidden className="mr-1 text-ink-faint">↳</span>
                    {label}
                  </>
                ) : (
                  label
                )
              }
            />
            <FacetSection
              title="TAGS"
              items={tagItems}
              selected={filters.tags}
              onToggle={(v) => toggleInSet("tags", v)}
            />
            <FacetSection
              title="ARTIST"
              items={artistItems}
              selected={filters.artists}
              onToggle={(v) => toggleInSet("artists", v)}
            />
            <FacetSection
              title="COLORIST"
              items={coloristItems}
              selected={filters.colorists}
              onToggle={(v) => toggleInSet("colorists", v)}
            />
            <FacetSection
              title="LETTERER"
              items={lettererItems}
              selected={filters.letterers}
              onToggle={(v) => toggleInSet("letterers", v)}
            />
            <FacetSection
              title="ARTIST'S AGE"
              items={ageItems}
              selected={filters.ages}
              onToggle={(v) => toggleInSet("ages", v)}
              renderLabel={formatAgeBin}
              viewSwitch={viewSwitch("age", "Show on cards")}
            />
            <FacetSection
              title="CREDITED"
              items={creditItems}
              selected={filters.credits}
              onToggle={(v) => toggleInSet("credits", v)}
            />

            {/* Actions on the narrowed set, so they close the list. The two
                ways across are plates in a gutter — what you can do with the
                narrowed set shouldn't look like more ways to narrow it — and
                the run is a line beneath them, since it is a thing the
                collection does rather than a place to go (see
                `VizLaunchButton`). */}
            {(onLaunchViz || (view && onViewChange)) && (
              <>
                <div
                  className="mx-3 mt-1"
                  style={{
                    height: "1px",
                    background: "var(--color-border, rgba(74,71,69,0.25))",
                  }}
                />
                {view && onViewChange && (
                  <div className="flex gap-1.5 px-3 pt-2.5">
                    {(["series", "artists"] as const).map((target) => (
                      <ViewControl
                        key={target}
                        target={target}
                        view={view}
                        onViewChange={(next) => {
                          setOpen(false);
                          // The switch is handed over only once the list has
                          // finished collapsing. Sent immediately, the page's
                          // own leaving fade starts on top of the collapse and
                          // the list darkens as it closes — two things
                          // happening to it at once, when only one of them is
                          // about the list.
                          handoverRef.current = window.setTimeout(() => {
                            handoverRef.current = null;
                            onViewChange(next);
                          }, CLOSE_MS);
                        }}
                      />
                    ))}
                  </div>
                )}
                {onLaunchViz && (
                  <div className="px-3 pt-2 pb-2.5">
                    <VizLaunchButton
                      onLaunch={() => {
                        setOpen(false);
                        onLaunchViz();
                      }}
                      disabled={vizDisabled}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}