import { describe, expect, it } from "vitest";
import { SoundChange } from "./soundChange";

const DT = 1 / 60;
const BINS = 1024;

/** A spectrum falling away from the bass, tilted by `tilt` dB at the top. */
function spectrum(level: number, tilt: number): Float32Array {
  return Float32Array.from({ length: BINS }, (_, i) => level + (tilt * i) / BINS);
}

/** The most it reported over `seconds` of one spectrum, with a beat in it. */
function play(change: SoundChange, seconds: number, level: number, tilt: number): number {
  let most = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const kick = 10 * Math.exp(-(i % 30) / 6);
    most = Math.max(most, change.update(spectrum(level + kick, tilt), DT));
  }
  return most;
}

describe("SoundChange", () => {
  it("does not call a steady beat a new section", () => {
    expect(play(new SoundChange(), 60, -50, -30)).toBeLessThan(0.5);
  });

  it("hears a different sound within three seconds", () => {
    const change = new SoundChange();
    play(change, 30, -50, -60);
    expect(play(change, 3, -50, -10)).toBeGreaterThan(1.3);
  });

  it("measures the next change from the section it accepted", () => {
    const change = new SoundChange();
    play(change, 30, -50, -60);
    play(change, 12, -50, -10);
    change.accept();
    expect(play(change, 10, -50, -10)).toBeLessThan(0.5);
  });

  it("does not report a change before there is anything to compare with", () => {
    const change = new SoundChange();
    play(change, 3, -50, -60);
    expect(play(change, 4, -50, -10)).toBe(0);
  });
});
