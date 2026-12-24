import { describe, expect, it } from "vitest";
import { AudioReactor } from "./AudioReactor";
import { TempoLock } from "./tempoLock";

const DT = 1 / 60;

/** Two minutes of 120bpm, so a bar is two real seconds. */
function locked(speed: number) {
  const tempo = new TempoLock();
  let real = 0;
  for (let i = 0; i < 60 * 120; i++) {
    real += DT;
    const bars = real / 2;
    tempo.update(
      { ...new AudioReactor().frame, silent: false, locked: true, bpm: 120, barCount: Math.floor(bars), barPhase: bars % 1 },
      1, speed, DT
    );
  }
  return { tempo, bars: real / 2 };
}

describe("TempoLock", () => {
  for (const speed of [0.5, 1, 2]) {
    it(`puts a delayed event on the bar at speed ${speed}`, () => {
      const { tempo, bars } = locked(speed);
      const lands = bars + tempo.alignedDelay(3, 1) / speed / 2;
      expect(Math.abs(lands - Math.round(lands))).toBeLessThan(0.01);
    });
  }

  it("keeps the bar right as soon as the speed is changed", () => {
    const { tempo } = locked(1);
    tempo.update(
      { ...new AudioReactor().frame, silent: false, locked: true, bpm: 120 },
      1, 2, DT
    );
    expect(tempo.barSeconds).toBeCloseTo(4, 2);
  });
});
