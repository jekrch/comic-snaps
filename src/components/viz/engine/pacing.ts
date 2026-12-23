import type { PostParams } from "./types";

/**
 * Everything that turns "a frame" back into a length of time.
 *
 * Several things in the engine happen once per drawn frame: the trail reads
 * itself back, the flow field decays, the governor asks how fast frames are
 * arriving. All of them were tuned on a 60Hz display, and a frame is not a unit
 * of time: on a 144Hz monitor the same trail was gone in under half as long,
 * and on a phone held to 30 it hung on for twice as long.
 */

/** The rate the per-frame amounts in the presets were authored at. */
export const REFERENCE_FPS = 60;

/**
 * How many reference frames `dt` real seconds are worth: 1 at 60fps, 2 at 30.
 *
 * Floored because a browser may hand out two callbacks with nearly the same
 * timestamp, and a step of nothing would hold the trail at full strength.
 */
export function referenceFrames(dt: number): number {
  return Math.max(0.1, dt * REFERENCE_FPS);
}

export interface TrailStep {
  amount: number;
  scale: number;
  rotate: number;
}

/**
 * The trail's per-frame decay, zoom and turn, for a frame lasting `frames`
 * reference frames. Decay and zoom compound, so they are powers; the turn adds.
 * Exactly the authored values at 60fps. Written into `out` so the draw
 * allocates nothing.
 */
export function trailStep(
  post: Pick<PostParams, "feedbackAmount" | "feedbackScale" | "feedbackRotate">,
  frames: number,
  out: TrailStep
): TrailStep {
  out.amount = post.feedbackAmount > 0 ? Math.pow(post.feedbackAmount, frames) : 0;
  out.scale = Math.pow(Math.max(0.001, post.feedbackScale), frames);
  out.rotate = post.feedbackRotate * frames;
  return out;
}

/**
 * Frame rate over a window: frames divided by the time they took.
 *
 * Not a mean of `1 / interval`, which over-reads whenever frames are uneven.
 * Alternating 8ms and 33ms is 48fps, and averaged as rates it is 75, so a run
 * that was visibly juddering looked to the governor like one with headroom.
 *
 * The single longest frame is left out. A shader compile or a garbage
 * collection is one long frame and says nothing about whether the device keeps
 * up; a device that does not keep up is slow on the others too.
 */
export class FrameMeter {
  private frames = 0;
  private elapsed = 0;
  private longest = 0;

  add(seconds: number): void {
    if (!(seconds > 0)) return;
    this.frames++;
    this.elapsed += seconds;
    if (seconds > this.longest) this.longest = seconds;
  }

  reset(): void {
    this.frames = 0;
    this.elapsed = 0;
    this.longest = 0;
  }

  /** The window's rate, or null if it held too few frames to say. Starts the
   *  next window either way. */
  take(): number | null {
    const rest = this.elapsed - this.longest;
    const fps = this.frames >= 2 && rest > 0 ? (this.frames - 1) / rest : null;
    this.reset();
    return fps;
  }
}
