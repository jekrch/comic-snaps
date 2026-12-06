import { describe, expect, it } from "vitest";
import { scoreVisualMatches } from "../../visualSearch/scoring";
import { keptCount, pairProbability, project2d, scorePhrase } from "./searchExamples";

/** A unit arrow pointing mostly along axis `i` of `d`. */
function arrow(d: number, i: number, lean = 0): number[] {
  const v = Array.from({ length: d }, (_, j) => (j === i ? 1 : lean));
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
}

describe("the search lesson's scoring", () => {
  const embeddings: Record<string, number[]> = {};
  for (let i = 0; i < 40; i++) embeddings[`p${i}`] = arrow(8, i % 8, 0.05 * (i % 5));
  const query = arrow(8, 3);

  it("keeps the same panels, in the same order, as visual search", () => {
    const s = scorePhrase("q", query, embeddings);
    const live = [...scoreVisualMatches(query, embeddings).keys()];
    expect(s.order.slice(0, s.kept).map((i) => s.ids[i])).toEqual(live);
  });

  it("always keeps the best three, however flat the scores", () => {
    expect(keptCount([0.1, 0.1, 0.1, 0.1, 0.1], 0.1, 1)).toBe(3);
  });

  it("turns a cosine into the training formula's probability", () => {
    expect(pairProbability(12.93 / 117.33, 117.33, -12.93)).toBeCloseTo(0.5, 6);
    expect(pairProbability(0, 117.33, -12.93)).toBeLessThan(1e-5);
  });

  it("flattens two separate clusters onto separate places", () => {
    const a = Array.from({ length: 10 }, (_, i) => [1 + 0.01 * i, 0, 0.01 * (i % 3)]);
    const b = Array.from({ length: 5 }, (_, i) => [0, 1 + 0.01 * i, 0]);
    const flat = project2d([...a, ...b]);
    const ax = flat.slice(0, 10).map((p) => p[0]);
    const bx = flat.slice(10).map((p) => p[0]);
    // Along the first direction, one cluster sits entirely to one side of the other.
    expect(Math.max(...ax) < Math.min(...bx) || Math.min(...ax) > Math.max(...bx)).toBe(true);
  });
});
