/**
 * The envelopes `audioBind.ts` is built from. No audio types and no composition
 * types, so each can be tested on its own.
 *
 * Every step is exact in `dt`, so a 144Hz display and a 30Hz phone see the same
 * gesture.
 */

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Frame-rate independent one-pole coefficient for a time constant. */
export function coefficient(dt: number, tau: number): number {
  return 1 - Math.exp(-dt / Math.max(1e-4, tau));
}

/** One pole with its own time constant in each direction. */
export function follow(value: number, target: number, dt: number, rise: number, fall: number): number {
  return value + (target - value) * coefficient(dt, target > value ? rise : fall);
}

/**
 * How far a band is over its usual level, 0..1.
 *
 * Nothing until it is louder than usual, which is most of what keeps a picture
 * calm: ordinary music does not move it, and the music being *more* does. Bends
 * toward 1, so a huge kick is only somewhat more than a big one.
 */
export function excess(ratio: number): number {
  return 1 - Math.exp(-1.1 * Math.max(0, ratio - 1.1));
}

/** What a drum's repeats settle to when it never stops, and how long it takes to
 *  get there and to recover. A kick on every beat for a minute eases back, so
 *  the same kick returning after eight bars away lands at full size again. */
const WORN = 0.68;
const WEAR_TAU = 14;
const RECOVER_TAU = 5;
/** Seconds without a hit before a drum counts as having stopped. */
const RESTING = 1.2;

/**
 * One drum: struck by a hit, then ringing down.
 *
 * Fast up and slow down, with the corner taken off the front. It is a decaying
 * charge seen through a short attack, which is what lets a hit look like a hit
 * without the picture jumping between two frames.
 */
export class Drum {
  value = 0;
  private charge = 0;
  private level = 0;
  private fresh = 1;
  private since = RESTING;

  /** Takes the larger of the ring and the hit, so a hit whose size is still
   *  being measured can be topped up. */
  strike(size: number): void {
    const wanted = clamp01(size) * this.fresh;
    this.since = 0;
    if (wanted > this.charge) this.charge = wanted;
  }

  advance(dt: number, attack: number, release: number): void {
    // Kept well apart: as the two meet, the peak of their difference vanishes.
    const rise = Math.min(attack, release * 0.6);
    this.charge *= Math.exp(-dt / release);
    this.level += (this.charge - this.level) * coefficient(dt, rise);
    // The attack eats part of the peak. Given back, so softening a hit changes
    // its shape and not its size.
    const ratio = rise / release;
    this.value = clamp01(this.level * Math.pow(ratio, -ratio / (1 - ratio)));
    this.since += dt;
    const resting = this.since > RESTING;
    this.fresh +=
      ((resting ? 1 : WORN) - this.fresh) * coefficient(dt, resting ? RECOVER_TAU : WEAR_TAU);
  }

  /** Back to full size: the music has moved on to something new. */
  refresh(): void {
    this.fresh = 1;
  }

  reset(): void {
    this.value = 0;
    this.charge = 0;
    this.level = 0;
    this.fresh = 1;
    this.since = RESTING;
  }
}
