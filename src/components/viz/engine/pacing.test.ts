import { describe, expect, it } from "vitest";
import { FrameMeter, referenceFrames, trailStep } from "./pacing";

const post = { feedbackAmount: 0.82, feedbackScale: 1.012, feedbackRotate: 0.002 };

/** Run the trail for `seconds` at `fps` and report what is left of it. */
function runTrail(fps: number, seconds: number) {
  const total = { amount: 1, scale: 1, rotate: 0 };
  const step = { amount: 0, scale: 1, rotate: 0 };
  for (let i = 0; i < fps * seconds; i++) {
    trailStep(post, referenceFrames(1 / fps), step);
    total.amount *= step.amount;
    total.scale *= step.scale;
    total.rotate += step.rotate;
  }
  return total;
}

describe("trailStep", () => {
  it("is the authored values at the reference rate", () => {
    const step = trailStep(post, referenceFrames(1 / 60), { amount: 0, scale: 1, rotate: 0 });
    expect(step.amount).toBeCloseTo(0.82, 10);
    expect(step.scale).toBeCloseTo(1.012, 10);
    expect(step.rotate).toBeCloseTo(0.002, 10);
  });

  it.each([30, 120, 144, 240])("fades, zooms and turns as far in a second at %ifps as at 60", (fps) => {
    const reference = runTrail(60, 1);
    const run = runTrail(fps, 1);
    expect(run.amount / reference.amount).toBeCloseTo(1, 6);
    expect(run.scale).toBeCloseTo(reference.scale, 6);
    expect(run.rotate).toBeCloseTo(reference.rotate, 6);
  });

  it("leaves a disabled trail disabled at any frame length", () => {
    const off = { ...post, feedbackAmount: 0 };
    for (const dt of [0, 1 / 240, 1 / 20]) {
      expect(trailStep(off, referenceFrames(dt), { amount: 1, scale: 1, rotate: 0 }).amount).toBe(0);
    }
  });

  it("still fades on a frame that took no time", () => {
    const step = trailStep(post, referenceFrames(0), { amount: 0, scale: 1, rotate: 0 });
    expect(step.amount).toBeLessThan(1);
  });
});

describe("FrameMeter", () => {
  const measure = (intervals: number[]) => {
    const meter = new FrameMeter();
    for (const interval of intervals) meter.add(interval);
    return meter.take();
  };

  it("reads an even run at its rate", () => {
    expect(measure(Array(60).fill(1 / 60))).toBeCloseTo(60, 6);
  });

  it("does not over-read uneven frames", () => {
    const juddering = Array.from({ length: 48 }, (_, i) => (i % 2 ? 0.0333 : 0.0083));
    expect(measure(juddering)).toBeGreaterThan(45);
    expect(measure(juddering)).toBeLessThan(52);
  });

  it("ignores a single stall", () => {
    expect(measure([...Array(40).fill(1 / 60), 0.4])).toBeCloseTo(60, 6);
  });

  it("reads a run that is slow throughout as slow", () => {
    expect(measure(Array(20).fill(1 / 20))).toBeCloseTo(20, 6);
  });

  it("has no answer for fewer than two frames, and starts over after each window", () => {
    const meter = new FrameMeter();
    meter.add(1);
    expect(meter.take()).toBeNull();
    meter.add(0.05);
    meter.add(0.05);
    expect(meter.take()).toBeCloseTo(20, 6);
    expect(meter.take()).toBeNull();
  });
});
