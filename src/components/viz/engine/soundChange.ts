import { coefficient } from "./groove";

/**
 * Whether the music has become different music.
 *
 * Loudness alone misses most of what makes a new section: a band dropping to a
 * piano, a bass line coming in, a string part taking over at the same level. So
 * this compares the balance of the whole spectrum over the last couple of
 * seconds with the balance over the last quarter minute, band by band and in
 * decibels, and measures the difference against how much that band normally
 * wanders. A busy, uneven track has to change more to count.
 *
 * It answers about two seconds after the change, which is what hearing enough
 * of the new part to be sure of it costs.
 */

const BANDS = 10;
/** Seconds of "now", of "before", and of a band's normal wandering. */
const NOW_TAU = 2.5;
const BEFORE_TAU = 16;
const WANDER_TAU = 20;
/** Both averages settle faster than that on the first sound they hear. */
const SETTLE = 0.3;
/** Square decibels every band is assumed to wander by, so that a very even
 *  track is not reported as changing whenever it breathes. */
const WANDER_FLOOR = 4;
/** Seconds of sound before there is a "before" to have left. */
const WARMUP = 10;
/** The bins read, as shares of the spectrum: above the DC bins and below the
 *  top octave, which a room or a codec removes. */
const FIRST_BIN = 2;
const LAST_SHARE = 0.6;

export class SoundChange {
  private readonly now = new Float64Array(BANDS);
  private readonly before = new Float64Array(BANDS);
  private readonly wander = new Float64Array(BANDS).fill(WANDER_FLOOR);
  private readonly power = new Float64Array(BANDS);
  private heard = 0;

  /** Fold one spectrum in, in decibels. 0 is the same music, about 1 is a
   *  passing change, and above about 1.3 is a different section. */
  update(decibels: Float32Array, dt: number): number {
    const last = Math.floor(decibels.length * LAST_SHARE);
    const scale = BANDS / Math.log(last / FIRST_BIN);
    this.power.fill(0);
    for (let i = FIRST_BIN; i < last; i++) {
      const band = Math.min(BANDS - 1, Math.floor(scale * Math.log(i / FIRST_BIN)));
      this.power[band] += Math.pow(10, decibels[i] / 10);
    }
    const first = this.heard === 0;
    this.heard += dt;
    const nowStep = coefficient(dt, Math.min(NOW_TAU, SETTLE + this.heard));
    const beforeStep = coefficient(dt, Math.min(BEFORE_TAU, SETTLE + this.heard));
    let sum = 0;
    for (let band = 0; band < BANDS; band++) {
      const level = 10 * Math.log10(this.power[band] + 1e-9);
      if (first) {
        this.now[band] = level;
        this.before[band] = level;
      }
      this.now[band] += (level - this.now[band]) * nowStep;
      this.before[band] += (level - this.before[band]) * beforeStep;
      const moved = (this.now[band] - this.before[band]) ** 2;
      const usual = this.wander[band];
      sum += moved / (usual + WANDER_FLOOR);
      // Bounded, or the change being measured would widen its own yardstick.
      this.wander[band] +=
        (Math.min(moved, 3 * usual + WANDER_FLOOR) - usual) * coefficient(dt, WANDER_TAU);
    }
    return this.heard < WARMUP ? 0 : Math.sqrt(sum / BANDS);
  }

  /** The new section is what the next one is compared with. */
  accept(): void {
    this.before.set(this.now);
  }

  reset(): void {
    this.heard = 0;
    this.wander.fill(WANDER_FLOOR);
  }
}
