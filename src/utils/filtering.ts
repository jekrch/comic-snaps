import type { Panel } from "../types";
import { ageBinOf } from "./artistAge";
import type { VisualScores } from "../visualSearch/scoring";

export interface Filters {
  decades: Set<string>;
  tags: Set<string>;
  artists: Set<string>;
  colorists: Set<string>;
  letterers: Set<string>;
  credits: Set<string>;
  postedBy: Set<string>;
  series: Set<string>;
  /** Publisher or imprint names. A parent matches its imprints' panels too,
   *  since a panel carries both (see `Panel.publisher`). */
  publishers: Set<string>;
  /** Ownership types like "Independent" or "Corporate-owned" (see
   *  `ownershipType`), and the top owners filed under "Corporate-owned"
   *  ("The Walt Disney Company"), matched against `Panel.owner`. A panel
   *  carries both, so selecting the type takes in every owner under it. */
  ownership: Set<string>;
  /** Artist's age at publication, as brackets like "30-34" (see `ageBinOf`). */
  ages: Set<string>;
  /** Free text, matched across every field a panel carries (see `panelHaystack`). */
  searchQuery: string;
}

/** The facet dimensions — every key of `Filters` that holds a set of values. */
export type FilterSetKey = Exclude<keyof Filters, "searchQuery">;

export const FILTER_SET_KEYS: FilterSetKey[] = [
  "decades",
  "tags",
  "artists",
  "colorists",
  "letterers",
  "credits",
  "postedBy",
  "series",
  "publishers",
  "ownership",
  "ages",
];

/** The facets a name elsewhere in the app can jump to the gallery by. */
export type BrowseDimension = "artists" | "colorists" | "letterers" | "credits" | "publishers";

export const EMPTY_FILTERS: Filters = {
  decades: new Set(),
  tags: new Set(),
  artists: new Set(),
  colorists: new Set(),
  letterers: new Set(),
  credits: new Set(),
  postedBy: new Set(),
  series: new Set(),
  publishers: new Set(),
  ownership: new Set(),
  ages: new Set(),
  searchQuery: "",
};

export function hasActiveFilters(filters: Filters): boolean {
  return activeFilterCount(filters) > 0;
}

export function activeFilterCount(filters: Filters): number {
  return (
    filters.decades.size +
    filters.tags.size +
    filters.artists.size +
    filters.colorists.size +
    filters.letterers.size +
    filters.credits.size +
    filters.postedBy.size +
    filters.series.size +
    filters.publishers.size +
    filters.ownership.size +
    filters.ages.size +
    (filters.searchQuery.trim() ? 1 : 0)
  );
}

/** The age bracket a panel files under, or null when the artist's age is unknown. */
export function getAgeBin(panel: Panel): string | null {
  return panel.artistAge != null ? ageBinOf(panel.artistAge) : null;
}

const matchesPublisher = (panel: Panel, publishers: Set<string>) =>
  publishers.size === 0 ||
  (!!panel.publisher && publishers.has(panel.publisher)) ||
  (!!panel.imprint && publishers.has(panel.imprint));

const matchesOwnership = (panel: Panel, ownership: Set<string>) =>
  ownership.size === 0 ||
  (!!panel.ownership && ownership.has(panel.ownership)) ||
  (!!panel.owner && ownership.has(panel.owner));

const matchesAge = (panel: Panel, ages: Set<string>) => {
  if (ages.size === 0) return true;
  const bin = getAgeBin(panel);
  return bin !== null && ages.has(bin);
};

export function getDecade(year: number): string {
  const d = Math.floor(year / 10) * 10;
  return `${d}s`;
}

/** Everything about a panel that free text can reach, lowercased into one blob. */
function panelHaystack(panel: Panel): string {
  const parts: (string | number | null | undefined)[] = [
    panel.title,
    panel.slug,
    panel.issue,
    panel.year,
    getDecade(panel.year),
    panel.artist,
    panel.postedBy,
    panel.publisher,
    panel.imprint,
    panel.notes,
    ...(panel.tags ?? []),
    ...(panel.colorists ?? []),
    ...(panel.letterers ?? []),
    ...(panel.credits ?? []),
  ];
  return parts.filter((v) => v !== null && v !== undefined && v !== "").join(" \n ").toLowerCase();
}

/** Whitespace-separated words, all of which have to land somewhere on a panel. */
export function searchTokens(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function matchesSearch(panel: Panel, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const hay = panelHaystack(panel);
  return tokens.every((t) => hay.includes(t));
}

/** Words a description is full of that say nothing about a panel's fields. */
const FILLER = new Set(["a", "an", "the", "of", "in", "on", "at", "with", "and", "or", "to", "for", "by", "from", "is", "are"]);

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The stricter word match visual search pairs with: every word that isn't
 * filler has to land as a whole word. Plain search matches inside words
 * ("car" finds "Carter"), which is right for finding a name from its first
 * letters but swamps a description's handful of visual matches.
 */
function matchesWholeWords(panel: Panel, tokens: string[]): boolean {
  const words = tokens.filter((t) => !FILLER.has(t));
  if (words.length === 0) return false;
  const hay = panelHaystack(panel);
  return words.every((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(w)}($|[^\\p{L}\\p{N}])`, "u").test(hay));
}

/**
 * The search, with visual search's matches for the same query when it's on:
 * a panel passes if it shows what the query describes, or if the query's
 * words name it (whole words, see `matchesWholeWords`), so an artist's or a
 * series' name still finds their panels. Off, it's the plain word search.
 */
function passesSearch(panel: Panel, tokens: string[], visual: VisualScores | undefined): boolean {
  if (!visual || tokens.length === 0) return matchesSearch(panel, tokens);
  return visual.has(panel.id) || matchesWholeWords(panel, tokens);
}

/** Whether a panel matches a free-text query the way the gallery search does. */
export function panelMatchesQuery(panel: Panel, query: string): boolean {
  return matchesSearch(panel, searchTokens(query));
}

export function applyFilters(panels: Panel[], filters: Filters, visual?: VisualScores): Panel[] {
  if (!hasActiveFilters(filters)) return panels;
  const tokens = searchTokens(filters.searchQuery);
  return panels.filter((p) => {
    if (filters.decades.size > 0 && !filters.decades.has(getDecade(p.year))) return false;
    if (filters.artists.size > 0 && !filters.artists.has(p.artist)) return false;
    if (filters.colorists.size > 0 && !(p.colorists ?? []).some((c) => filters.colorists.has(c))) return false;
    if (filters.letterers.size > 0 && !(p.letterers ?? []).some((l) => filters.letterers.has(l))) return false;
    if (filters.credits.size > 0 && !(p.credits ?? []).some((c) => filters.credits.has(c))) return false;
    if (filters.postedBy.size > 0 && !filters.postedBy.has(p.postedBy)) return false;
    if (filters.series.size > 0 && !filters.series.has(p.title)) return false;
    if (!matchesPublisher(p, filters.publishers)) return false;
    if (!matchesOwnership(p, filters.ownership)) return false;
    if (!matchesAge(p, filters.ages)) return false;
    if (filters.tags.size > 0) {
      const panelTags = p.tags ?? [];
      if (!panelTags.some((t:any) => filters.tags.has(t))) return false;
    }
    if (!passesSearch(p, tokens, visual)) return false;
    return true;
  });
}

export function computeFacets(panels: Panel[], filters: Filters, visual?: VisualScores) {
  const tokens = searchTokens(filters.searchQuery);
  const decadeCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  const artistCounts = new Map<string, number>();
  const coloristCounts = new Map<string, number>();
  const lettererCounts = new Map<string, number>();
  const creditCounts = new Map<string, number>();
  const postedByCounts = new Map<string, number>();
  const seriesCounts = new Map<string, number>();
  const publisherCounts = new Map<string, number>();
  const ownershipCounts = new Map<string, number>();
  const ageCounts = new Map<string, number>();

  for (const p of panels) {
    // pass flags per facet dimension; each facet is counted against all
    // filters except its own so the counts reflect what selecting it adds
    const pass = {
      decades: filters.decades.size === 0 || filters.decades.has(getDecade(p.year)),
      tags: filters.tags.size === 0 || (p.tags ?? []).some((t) => filters.tags.has(t)),
      artists: filters.artists.size === 0 || filters.artists.has(p.artist),
      colorists: filters.colorists.size === 0 || (p.colorists ?? []).some((c) => filters.colorists.has(c)),
      letterers: filters.letterers.size === 0 || (p.letterers ?? []).some((l) => filters.letterers.has(l)),
      credits: filters.credits.size === 0 || (p.credits ?? []).some((c) => filters.credits.has(c)),
      postedBy: filters.postedBy.size === 0 || filters.postedBy.has(p.postedBy),
      series: filters.series.size === 0 || filters.series.has(p.title),
      publishers: matchesPublisher(p, filters.publishers),
      ownership: matchesOwnership(p, filters.ownership),
      ages: matchesAge(p, filters.ages),
      // Not a facet of its own, so nothing skips it: the query narrows every
      // count, the same as it narrows the grid.
      search: passesSearch(p, tokens, visual),
    };

    const passAllExcept = (skip: keyof typeof pass) =>
      (Object.keys(pass) as (keyof typeof pass)[]).every((k) => k === skip || pass[k]);

    if (passAllExcept("decades")) {
      const dec = getDecade(p.year);
      decadeCounts.set(dec, (decadeCounts.get(dec) ?? 0) + 1);
    }
    if (passAllExcept("tags")) {
      for (const t of p.tags ?? []) {
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }
    if (passAllExcept("artists")) {
      artistCounts.set(p.artist, (artistCounts.get(p.artist) ?? 0) + 1);
    }
    if (passAllExcept("colorists")) {
      for (const c of p.colorists ?? []) {
        coloristCounts.set(c, (coloristCounts.get(c) ?? 0) + 1);
      }
    }
    if (passAllExcept("letterers")) {
      for (const l of p.letterers ?? []) {
        lettererCounts.set(l, (lettererCounts.get(l) ?? 0) + 1);
      }
    }
    if (passAllExcept("credits")) {
      for (const c of p.credits ?? []) {
        creditCounts.set(c, (creditCounts.get(c) ?? 0) + 1);
      }
    }
    if (passAllExcept("postedBy")) {
      postedByCounts.set(p.postedBy, (postedByCounts.get(p.postedBy) ?? 0) + 1);
    }
    if (passAllExcept("series")) {
      seriesCounts.set(p.title, (seriesCounts.get(p.title) ?? 0) + 1);
    }
    if (passAllExcept("publishers")) {
      for (const name of [p.publisher, p.imprint]) {
        if (name) publisherCounts.set(name, (publisherCounts.get(name) ?? 0) + 1);
      }
    }
    if (passAllExcept("ownership")) {
      for (const name of [p.ownership, p.owner]) {
        if (name) ownershipCounts.set(name, (ownershipCounts.get(name) ?? 0) + 1);
      }
    }
    if (passAllExcept("ages")) {
      const bin = getAgeBin(p);
      if (bin) ageCounts.set(bin, (ageCounts.get(bin) ?? 0) + 1);
    }
  }

  return { decadeCounts, tagCounts, artistCounts, coloristCounts, lettererCounts, creditCounts, postedByCounts, seriesCounts, publisherCounts, ownershipCounts, ageCounts };
}
