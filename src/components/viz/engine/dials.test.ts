import { describe, expect, it } from "vitest";
import { DIALS_MAX, fillDials } from "./dials";

const at = (phase: number, amount = 1, swing = 1.2) => {
  const out = new Array<number>(DIALS_MAX).fill(NaN);
  fillDials(out, amount, swing, phase);
  return out;
};

describe("fillDials", () => {
  it("brings every ring back into line twice a cycle", () => {
    for (const phase of [0, Math.PI, Math.PI * 2]) {
      for (const angle of at(phase)) expect(angle).toBeCloseTo(0, 10);
    }
  });

  it("turns neighbouring rings against each other in between", () => {
    const [, second, third] = at(0.6);
    expect(Math.sign(second)).toBe(-Math.sign(third));
  });

  it("never turns a ring past the swing it was given", () => {
    for (let phase = 0; phase < Math.PI * 2; phase += 0.05) {
      for (const angle of at(phase)) expect(Math.abs(angle)).toBeLessThanOrEqual(1.2);
    }
  });

  it("leaves the frame whole at an amount of zero", () => {
    for (const angle of at(1, 0)) expect(Math.abs(angle)).toBe(0);
  });
});
