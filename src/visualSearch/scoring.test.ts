import { describe, expect, it } from "vitest";
import { normalizeQuery, orderByVisualScore, scoreVisualMatches } from "./scoring";

/** A unit vector along `axis` in `dim` dimensions, nudged by `noise`. */
function unit(dim: number, axis: number, noise = 0): number[] {
  const v = Array.from({ length: dim }, (_, i) => (i === axis ? 1 : noise));
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
}

describe("scoreVisualMatches", () => {
  // Forty panels pointing along axis 1; three along axis 0, the query's.
  const embeddings: Record<string, number[]> = {};
  for (let i = 0; i < 40; i++) embeddings[`other-${i}`] = unit(4, 1, (i % 5) * 0.01);
  embeddings["hit-a"] = unit(4, 0, 0.0);
  embeddings["hit-b"] = unit(4, 0, 0.05);
  embeddings["hit-c"] = unit(4, 0, 0.1);
  const query = unit(4, 0);

  it("keeps panels standing well clear of the gallery, best first", () => {
    const scores = scoreVisualMatches(query, embeddings);
    expect([...scores.keys()]).toEqual(["hit-a", "hit-b", "hit-c"]);
    for (const z of scores.values()) expect(z).toBeGreaterThan(2);
  });

  it("always returns the best few, even when nothing stands out", () => {
    const flat: Record<string, number[]> = {};
    for (let i = 0; i < 10; i++) flat[`p${i}`] = unit(4, 1, i * 0.001);
    const scores = scoreVisualMatches(unit(4, 2), flat, { minHits: 3 });
    expect(scores.size).toBe(3);
  });

  it("skips vectors of the wrong length and copes with an empty file", () => {
    expect(scoreVisualMatches(query, { short: [1, 0] }).size).toBe(0);
    expect(scoreVisualMatches(query, {}).size).toBe(0);
  });
});

describe("orderByVisualScore", () => {
  it("puts visual matches first by score, then text-only matches in their own order", () => {
    const panels = [{ id: "t1" }, { id: "v-low" }, { id: "t2" }, { id: "v-high" }];
    const scores = new Map([
      ["v-high", 3.5],
      ["v-low", 2.1],
    ]);
    expect(orderByVisualScore(panels, scores).map((p) => p.id)).toEqual(["v-high", "v-low", "t1", "t2"]);
  });
});

describe("normalizeQuery", () => {
  it("matches the Python SigLIP tokenizer's canonical text", () => {
    expect(normalizeQuery("  A  Dog\tin the RAIN ")).toBe("a dog in the rain");
    expect(normalizeQuery("a dog, in the rain!")).toBe("a dog in the rain");
    expect(normalizeQuery("close-up of a man's face")).toBe("closeup of a mans face");
  });
});
