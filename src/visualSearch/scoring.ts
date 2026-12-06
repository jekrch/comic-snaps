/**
 * Visual search: which panels show what a typed phrase describes.
 *
 * The phrase is embedded by SigLIP's text tower (in the worker) into the same
 * 768-number space `embeddings.json` holds the panels in, so a panel's match
 * is the cosine between the two. Here that's a dot product: both sides are
 * unit length.
 *
 * Raw cosines don't make a usable cut-off on this gallery. A comic panel
 * never looks much like a photo caption, so even a dead-on match scores
 * under 0.1 (0.066–0.097 for the Guide's example phrases), and how high the
 * best match goes swings from phrase to
 * phrase. What does hold is the shape: the panels that show the thing stand
 * clear of the rest. So each panel's cosine is standardised against the whole
 * gallery's for that phrase (a z-score), and a panel matches when it stands
 * MIN_Z or more spreads above the gallery's mean. Measured on the gallery as
 * it was (374 panels, 30 test phrases), that keeps 6–18 panels a phrase, and
 * the ones it keeps are the ones a person would pick.
 *
 * Wrapping the phrase as "a comic panel of …" was tried and dropped: every
 * panel matches the "comic panel" part, which lifts the whole gallery and
 * blurs the ranking.
 */

/** Standard deviations above the gallery mean a panel must sit to match. */
export const MIN_Z = 2;

/** However flat a phrase's scores are, the best few always come back. */
export const MIN_HITS = 3;

/** Panel id → z-score, best first. */
export type VisualScores = Map<string, number>;

/** Python's `string.punctuation`. */
const PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g;

/**
 * The phrase as SigLIP was trained to read it, and as it's cached: lower
 * case, ASCII punctuation removed, whitespace collapsed. The Python
 * tokenizer does this itself (`canonicalize_text` plus `do_lower_case`);
 * transformers.js doesn't, and without it "A Dog" and "a dog" tokenize to
 * different ids and land in different places.
 */
export function normalizeQuery(query: string): string {
  return query.toLowerCase().replace(PUNCTUATION, "").replace(/\s+/g, " ").trim();
}

/**
 * The panels a query vector matches, as z-scores, highest first. Panels with
 * no embedding (added since the file was last computed) can't match.
 */
export function scoreVisualMatches(
  query: ArrayLike<number>,
  embeddings: Record<string, ArrayLike<number>>,
  { minZ = MIN_Z, minHits = MIN_HITS }: { minZ?: number; minHits?: number } = {}
): VisualScores {
  const ids: string[] = [];
  const cos: number[] = [];
  for (const [id, vec] of Object.entries(embeddings)) {
    if (vec.length !== query.length) continue;
    let s = 0;
    for (let i = 0; i < vec.length; i++) s += vec[i] * query[i];
    ids.push(id);
    cos.push(s);
  }
  const n = cos.length;
  if (n === 0) return new Map();

  let mean = 0;
  for (const c of cos) mean += c;
  mean /= n;
  let variance = 0;
  for (const c of cos) variance += (c - mean) ** 2;
  const sd = Math.sqrt(variance / n) || 1;

  const ranked = ids
    .map((id, i) => ({ id, z: (cos[i] - mean) / sd }))
    .sort((a, b) => b.z - a.z);

  const out: VisualScores = new Map();
  for (const [rank, { id, z }] of ranked.entries()) {
    if (z < minZ && rank >= minHits) break;
    out.set(id, z);
  }
  return out;
}

/**
 * The Match sort: the search results in order, best match first. With
 * visual search on, the filter keeps only visual matches, so every panel
 * here has a score; any that somehow doesn't keeps the order it came in,
 * after the rest.
 */
export function orderByVisualScore<T extends { id: string }>(panels: T[], scores: VisualScores): T[] {
  const visual = panels.filter((p) => scores.has(p.id));
  visual.sort((a, b) => scores.get(b.id)! - scores.get(a.id)!);
  const textOnly = panels.filter((p) => !scores.has(p.id));
  return [...visual, ...textOnly];
}
