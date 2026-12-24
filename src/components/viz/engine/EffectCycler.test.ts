import { describe, expect, it } from "vitest";
import { DEFAULT_POST } from "../vizConfig";
import { EffectCycler } from "./EffectCycler";
import { Rng } from "./rng";
import { SafetyGovernor } from "./safety";

describe("EffectCycler", () => {
  it("answers a new section even when every slot is taken", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const cycler = new EffectCycler(() => new Rng(seed), new SafetyGovernor());
      let time = 0;
      // A short interval, so the slots fill and stay full.
      const step = () => cycler.apply({ ...DEFAULT_POST }, (time += 1 / 30), 0.9, 2);
      for (let i = 0; i < 30 * 40; i++) step();
      const before = new Set(cycler.runningIds);
      cycler.cue();
      step();
      expect(cycler.runningIds.some((id) => !before.has(id))).toBe(true);
    }
  });
});
