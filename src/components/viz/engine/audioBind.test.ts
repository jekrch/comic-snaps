import { describe, expect, it } from "vitest";
import { DEFAULT_POST } from "../vizConfig";
import { AudioReactor, type AudioFrame } from "./AudioReactor";
import { AudioBinding } from "./audioBind";
import { SafetyGovernor } from "./safety";

const DT = 1 / 60;

function rig(attack = 1) {
  const binding = new AudioBinding();
  const safety = new SafetyGovernor();
  const step = (over: Partial<AudioFrame> | null) =>
    binding.update(
      over && { ...new AudioReactor().frame, silent: false, level: 0.7, ...over },
      1, attack, 0.4, DT, safety
    );
  return { binding, step };
}

/** A kick on every half second, as the reactor reports one. */
function kick(i: number): Partial<AudioFrame> {
  const since = i % 30;
  return { bass: 4 * Math.exp(-since / 5), hitLow: since < 4 ? 1 : 0, onsetLow: since === 0 };
}

describe("AudioBinding", () => {
  it("leaves the composition alone when nothing is being listened to", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 60; i++) step(null);
    const post = { ...DEFAULT_POST };
    binding.applyPost(post);
    expect(post).toEqual(DEFAULT_POST);
    expect(binding.pulse(0)).toBe(1);
    expect(binding.glide).toEqual({ x: 0, y: 0, overscan: 1 });
    expect(binding.pace).toBe(1);
  });

  it("never jumps the picture, however hard the drums are hit", () => {
    const { binding, step } = rig();
    let last: number[] | null = null;
    for (let i = 0; i < 1800; i++) {
      step({ ...kick(i), hitMid: i % 60 < 4 ? 1 : 0 });
      const { x, y, overscan } = binding.glide;
      const now = [x, y, overscan * binding.pulse(0)];
      // Under 5% of the frame a second, in any direction.
      if (last) for (let k = 0; k < 3; k++) expect(Math.abs(now[k] - last[k]) / DT).toBeLessThan(0.05);
      expect(Math.hypot(x, y)).toBeLessThanOrEqual((overscan - 1) / 2);
      last = now;
    }
  });

  it("goes faster while there is more bass than usual and eases off after", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 600; i++) step({});
    const cruising = binding.flight;
    for (let i = 0; i < 30; i++) step({ bass: 3 });
    expect(binding.flight).toBeGreaterThan(cruising * 1.3);
    for (let i = 0; i < 6; i++) step({});
    expect(binding.flight).toBeGreaterThan(cruising * 1.2);
    for (let i = 0; i < 180; i++) step({});
    expect(binding.flight).toBeCloseTo(cruising, 1);
  });

  it("does not reshape the frame on a drum", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 900; i++) step({});
    const warp = () => {
      const post = { ...DEFAULT_POST, warp: 0.4 };
      binding.applyPost(post);
      return post.warp;
    };
    const before = warp();
    for (let i = 0; i < 15; i++) step(kick(i));
    expect(Math.abs(warp() - before)).toBeLessThan(0.005);
  });

  it("shows no single hits with attack all the way down", () => {
    const { binding, step } = rig(0);
    for (let i = 0; i < 300; i++) step({ ...kick(i), onset: i % 30 === 0, onsetStrength: 1 });
    expect(binding.channels.kick).toBe(0);
    expect(binding.channels.accent).toBe(0);
  });

  it("never pushes a mirror past whole", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 900; i++) step({ bass: 5, level: 1, loudness: 2.5 });
    const post = { ...DEFAULT_POST, kaleido: 0.95 };
    binding.applyPost(post);
    expect(post.kaleido).toBeGreaterThan(0.95);
    expect(post.kaleido).toBeLessThan(1);
  });

  it("comes to rest when the music stops", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 300; i++) step(kick(i));
    for (let i = 0; i < 1800; i++) step(null);
    expect(binding.pulse(0)).toBeCloseTo(1, 4);
    expect(binding.flight).toBeCloseTo(1, 3);
    expect(binding.autonomy).toBeCloseTo(1, 3);
  });

  it("passes a new section on once, whole", () => {
    const { binding, step } = rig();
    step({ section: true });
    expect(binding.section).toBe(1);
    step({});
    expect(binding.section).toBe(0);
  });

  it("shows a drum in a preset with no bloom, without flashing", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 900; i++) step(kick(i));
    const seen: number[] = [];
    for (let i = 0; i < 60; i++) {
      step(kick(i));
      const post = { ...DEFAULT_POST, bloom: 0 };
      binding.applyPost(post);
      seen.push(post.exposure);
    }
    const swing = Math.max(...seen) / Math.min(...seen) - 1;
    expect(swing).toBeGreaterThan(0.02);
    // The accepted line for a flash is a tenth.
    expect(swing).toBeLessThan(0.1);
  });

  it("hurries and slows the drift with the bass, never stopping or reversing it", () => {
    const { binding, step } = rig();
    let most = 0;
    let least = 0;
    let sum = 0;
    for (let i = 0; i < 3600; i++) {
      step(i % 480 < 240 ? kick(i) : {});
      most = Math.max(most, binding.sway);
      least = Math.min(least, binding.sway);
      sum += binding.sway;
    }
    expect(most).toBeGreaterThan(0.4);
    expect(least).toBeLessThan(-0.1);
    expect(least).toBeGreaterThan(-1);
    expect(Math.abs(sum / 3600)).toBeLessThan(0.15);
  });

  it("holds back through a breakdown and lets go when the bass returns", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 900; i++) step(kick(i));
    const before = binding.pace;
    for (let i = 0; i < 600; i++) step({ bass: 0.2, inBreak: true });
    const held = binding.pace;
    expect(held).toBeLessThan(before * 0.7);
    expect(held).toBeGreaterThan(0.3);
    step({ bass: 4, drop: 1 });
    for (let i = 1; i < 30; i++) step(kick(i));
    expect(binding.pace).toBeGreaterThan(before);
    for (let i = 0; i < 900; i++) step(kick(i));
    expect(Math.abs(binding.pace - before)).toBeLessThan(0.8);
    expect(binding.channels.surge).toBeLessThan(0.01);
  });

  it("marks new sections and drops with ink, and not loud hits", () => {
    const { binding, step } = rig();
    for (let i = 0; i < 1200; i++) {
      step({ ...kick(i), onset: i % 30 === 0, onsetStrength: i % 120 === 0 ? 1 : 0.3 });
      expect(binding.channels.accent).toBe(0);
    }
    step({ section: true });
    for (let i = 0; i < 6; i++) step({});
    expect(binding.channels.accent).toBeGreaterThan(0.3);
  });
});
