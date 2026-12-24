import { describe, expect, it } from "vitest";
import { Drum, excess, follow } from "./groove";

/** Highest value over a second after one strike. */
function peak(fps: number, size: number): number {
  const drum = new Drum();
  drum.strike(size);
  let top = 0;
  for (let i = 0; i < fps; i++) {
    drum.advance(1 / fps, 0.035, 0.3);
    top = Math.max(top, drum.value);
  }
  return top;
}

describe("Drum", () => {
  it("reaches the size it was struck at, at any frame rate", () => {
    for (const fps of [30, 60, 144]) expect(Math.abs(peak(fps, 0.8) - 0.8)).toBeLessThan(0.16);
  });

  it("answers a harder hit with a bigger one", () => {
    expect(peak(60, 0.9)).toBeGreaterThan(2 * peak(60, 0.4));
  });

  it("eases back on a part that never stops, and recovers when it does", () => {
    const drum = new Drum();
    const lastPeak = (beats: number) => {
      let top = 0;
      for (let i = 0; i < beats * 30; i++) {
        if (i % 30 === 0) {
          top = 0;
          drum.strike(1);
        }
        drum.advance(1 / 60, 0.035, 0.2);
        top = Math.max(top, drum.value);
      }
      return top;
    };
    const first = lastPeak(1);
    const worn = lastPeak(80);
    expect(worn).toBeLessThan(first * 0.85);
    for (let i = 0; i < 900; i++) drum.advance(1 / 60, 0.035, 0.2);
    expect(lastPeak(1)).toBeGreaterThan(worn * 1.15);
  });
});

describe("excess", () => {
  it("is nothing for ordinary or quiet music, and grows without reaching 1", () => {
    expect(excess(0.4)).toBe(0);
    expect(excess(1)).toBe(0);
    expect(excess(2)).toBeGreaterThan(excess(1.5));
    expect(excess(9)).toBeLessThan(1);
  });
});

describe("follow", () => {
  it("lands in the same place at any frame rate", () => {
    const run = (fps: number) => {
      let value = 0;
      for (let i = 0; i < fps / 2; i++) value = follow(value, 1, 1 / fps, 0.3, 1);
      return value;
    };
    expect(run(30)).toBeCloseTo(run(144), 5);
  });
});
