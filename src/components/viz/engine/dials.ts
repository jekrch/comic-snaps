/**
 * The dials: the frame cut into concentric rings, each turned as a rigid piece.
 *
 * Every ring's angle is a whole-number multiple of one phase put through a
 * cubed sine. Whole numbers mean that twice a cycle every ring is back at zero
 * at once and the panel is whole again; the cube makes them linger there, so the
 * reassembled picture is a passage of the piece and not an instant of it.
 *
 * Worked out here once a frame because none of it depends on the pixel.
 */

/** Most rings the shader carries. */
export const DIALS_MAX = 12;

const RATES = [1, 2, 1, 3, 2, 1];
/** The middle disc is where a face usually is, so it turns least. */
const CENTRE_SHARE = 0.35;

/** Fill `out` with each ring's angle in radians, innermost first. */
export function fillDials(out: number[], amount: number, swing: number, phase: number): void {
  for (let i = 0; i < DIALS_MAX; i++) {
    const wave = Math.sin(phase * RATES[i % RATES.length]);
    const reach = i === 0 ? CENTRE_SHARE : 0.7 + 0.3 * Math.cos(i * 2.4);
    out[i] = amount * swing * (i % 2 ? -1 : 1) * reach * wave * wave * wave;
  }
}
