import { describe, expect, it } from "vitest";
import type { Panel } from "../types";
import { PROMO_PANEL, withPromo } from "./PromoCard";

const wall = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }) as Panel);

describe("withPromo", () => {
  it("puts the advert first and keeps every panel in order", () => {
    const panels = wall(12);
    expect(withPromo(panels)).toEqual([PROMO_PANEL, ...panels]);
  });

  it("leaves an empty wall alone", () => {
    expect(withPromo([])).toEqual([]);
  });
});
