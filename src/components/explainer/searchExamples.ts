import { useEffect, useMemo, useState } from "react";
import type { Panel } from "../../types";
import { loadEmbeddings, peekEmbeddings } from "../../utils/sorting";
import { MIN_HITS, MIN_Z } from "../../visualSearch/scoring";

/**
 * The visual search lesson's worked examples: a few phrases' SigLIP text
 * arrows, written by scripts/compute-search-examples.py to
 * public/data/search-examples.json, scored here against the gallery's own
 * SigLIP arrows the way visual search scores a typed phrase. Only the text
 * side is stored, so the numbers follow the gallery as panels are added.
 */

export interface TokenExample {
  raw: string;
  clean: string;
  pieces: string[];
  ids: number[];
}

export interface SearchExamples {
  model: string;
  /** SigLIP's trained logit scale t: the training logit is t × cosine + b. */
  scale: number;
  bias: number;
  phrases: { q: string; vector: number[] }[];
  wrapped: { q: string; vector: number[] };
  tokens: TokenExample[];
  measured: { shortPadding: number; dogPuppy: number };
}

let loaded: Promise<SearchExamples | null> | null = null;

export function loadSearchExamples(): Promise<SearchExamples | null> {
  loaded ??= fetch(`${import.meta.env.BASE_URL}data/search-examples.json`)
    .then((res) => (res.ok ? (res.json() as Promise<SearchExamples>) : null))
    .catch(() => null);
  return loaded;
}

/** One phrase scored against every panel. */
export interface PhraseScores {
  q: string;
  /** Panel ids and their cosines, in the same order. */
  ids: string[];
  cos: number[];
  mean: number;
  /** Standard deviation of `cos`. */
  sd: number;
  /** Indices into `ids`, best first. */
  order: number[];
  /** How many come back: every panel `MIN_Z` spreads up, and never fewer than `MIN_HITS`. */
  kept: number;
}

function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** As `scoreVisualMatches` does it, keeping every panel's cosine for the figures. */
export function scorePhrase(
  q: string,
  vector: number[],
  embeddings: Record<string, ArrayLike<number>>,
  minZ = MIN_Z,
): PhraseScores {
  const ids: string[] = [];
  const cos: number[] = [];
  for (const [id, v] of Object.entries(embeddings)) {
    if (v.length !== vector.length) continue;
    ids.push(id);
    cos.push(dot(v, vector));
  }
  const n = cos.length || 1;
  const mean = cos.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(cos.reduce((a, c) => a + (c - mean) ** 2, 0) / n) || 1;
  const order = cos.map((_, i) => i).sort((a, b) => cos[b] - cos[a]);
  return { q, ids, cos, mean, sd, order, kept: keptCount(cos, mean, sd, minZ) };
}

export function keptCount(cos: number[], mean: number, sd: number, minZ = MIN_Z): number {
  const passing = cos.filter((c) => (c - mean) / sd >= minZ).length;
  return Math.min(cos.length, Math.max(passing, MIN_HITS));
}

/** The training formula's yes-or-no answer for one cosine. */
export function pairProbability(cos: number, scale: number, bias: number): number {
  return 1 / (1 + Math.exp(-(scale * cos + bias)));
}

/**
 * The two directions along which `points` vary most (principal components),
 * found by power iteration, and every point's position along them.
 */
export function project2d(points: number[][], iterations = 60): [number, number][] {
  const n = points.length;
  const d = points[0]?.length ?? 0;
  if (n === 0 || d === 0) return [];
  const mean = new Array<number>(d).fill(0);
  for (const p of points) for (let j = 0; j < d; j++) mean[j] += p[j] / n;
  const X = points.map((p) => p.map((x, j) => x - mean[j]));
  const axes: number[][] = [];
  for (let k = 0; k < 2; k++) {
    // A fixed start, so the picture is the same on every visit.
    let v = Array.from({ length: d }, (_, j) => Math.sin(j * 12.9898 + k * 78.233));
    for (let it = 0; it < iterations; it++) {
      const next = new Array<number>(d).fill(0);
      for (const row of X) {
        const s = dot(row, v);
        for (let j = 0; j < d; j++) next[j] += s * row[j];
      }
      for (const a of axes) {
        const s = dot(next, a);
        for (let j = 0; j < d; j++) next[j] -= s * a[j];
      }
      const norm = Math.sqrt(dot(next, next)) || 1;
      v = next.map((x) => x / norm);
    }
    axes.push(v);
  }
  return X.map((row) => [dot(row, axes[0]), dot(row, axes[1])]);
}

/** What the lesson quotes and draws, measured on the gallery as it is now. */
export interface SearchStats {
  data: SearchExamples;
  phrases: PhraseScores[];
  wrapped: PhraseScores;
  panels: Map<string, Panel>;
  /** Median cosine between two different panels, from a sample of pairs. */
  panelPanel: number;
  /** Lowest and highest cosine between any example phrase and any panel. */
  phrasePanel: [number, number];
  /** Lowest and highest cosine between two example phrases. */
  phrasePhrase: [number, number];
  /** The 2-D picture of every panel and phrase: panels first, then phrases. */
  map: { panels: [number, number][]; phrases: [number, number][] };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function searchStats(data: SearchExamples, embeddings: Record<string, number[]>, panels: Panel[]): SearchStats {
  const phrases = data.phrases.map((p) => scorePhrase(p.q, p.vector, embeddings));
  const wrapped = scorePhrase(data.wrapped.q, data.wrapped.vector, embeddings);

  const vecs = Object.values(embeddings).filter((v) => v.length === data.phrases[0].vector.length);
  // Every pair would be ~70k dot products; a fixed stride of them is plenty for a median.
  const pairCos: number[] = [];
  for (let i = 0; i < vecs.length; i++)
    for (let j = i + 1; j < vecs.length; j += 7) pairCos.push(dot(vecs[i], vecs[j]));

  let lo = Infinity;
  let hi = -Infinity;
  for (const p of phrases) for (const c of p.cos) ((lo = Math.min(lo, c)), (hi = Math.max(hi, c)));
  let tlo = Infinity;
  let thi = -Infinity;
  for (let i = 0; i < data.phrases.length; i++)
    for (let j = i + 1; j < data.phrases.length; j++) {
      const c = dot(data.phrases[i].vector, data.phrases[j].vector);
      tlo = Math.min(tlo, c);
      thi = Math.max(thi, c);
    }

  const flat = project2d([...vecs, ...data.phrases.map((p) => p.vector)]);
  return {
    data,
    phrases,
    wrapped,
    panels: new Map(panels.map((p) => [p.id, p])),
    panelPanel: median(pairCos),
    phrasePanel: [lo, hi],
    phrasePhrase: [tlo, thi],
    map: {
      panels: flat.slice(0, vecs.length),
      phrases: flat.slice(vecs.length),
    },
  };
}

/**
 * The lesson's numbers: undefined while loading, null if the examples or
 * the gallery's SigLIP arrows couldn't be loaded.
 */
export function useSearchStats(panels: Panel[]): SearchStats | null | undefined {
  const [data, setData] = useState<SearchExamples | null | undefined>(undefined);
  const [embeddings, setEmbeddings] = useState<Record<string, number[]> | null | undefined>(
    () => peekEmbeddings("embedding-siglip") ?? undefined,
  );
  useEffect(() => {
    let live = true;
    loadSearchExamples().then((d) => live && setData(d));
    loadEmbeddings("embedding-siglip").then(
      (e) => live && setEmbeddings(e),
      () => live && setEmbeddings(null),
    );
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => {
    if (data === null || embeddings === null) return null;
    if (!data || !embeddings) return undefined;
    return searchStats(data, embeddings, panels);
  }, [data, embeddings, panels]);
}

/** A phrase's scores by its text. */
export function phrase(stats: SearchStats, q: string): PhraseScores | undefined {
  return stats.phrases.find((p) => p.q === q);
}
