import type { AudioFrame } from "./AudioReactor";
import { BEATS_PER_BAR } from "./AudioReactor";
import { Drum, clamp01, coefficient, excess, follow } from "./groove";
import type { SafetyGovernor } from "./safety";
import type { PostParams } from "./types";

/**
 * What the music does to the composition.
 *
 * One more pass over the parameters the config authored, like `Wander` and
 * `EffectCycler`, and the order it runs in matters more than what it contains.
 *
 * ## The rule
 *
 * **Music changes how fast things move, how they are lit, and when they change.
 * It never says where the picture is.** Two earlier versions broke this, one
 * by moving the frame on the beat grid and one by moving it on every drum hit.
 * Both were in time and both were unpleasant, because what is on screen is a
 * whole page of artwork, and a page that jumps is a page being shaken.
 *
 * It is also how the long-lived visualizers work. In MilkDrop, `zoom` is the
 * speed of the trail and not the size of the picture; of the 504 presets
 * shipped with Butterchurn, about half put no audio into their motion at all,
 * and the commonest binding among the rest is `max(0, bass_att - 1.1)`, smoothed
 * bass and only when there is more of it than usual. Synesthesia hands scenes
 * clocks that run faster when a band is loud, and keeps hits separate from
 * them.
 *
 * ## The channels
 *
 * - **Drive**, per band: how far over its usual level it is, up in a tenth of a
 *   second and down in a half. Spent on speeds.
 * - **Presence**: how much music there is, over seconds. Spent on depth, which
 *   is anything that would reshape the frame if it moved quickly.
 * - **Hits**: kick and snare, spent on light and ink. They have no velocity.
 * - **Structure**: sections, drops and the bar, spent by the director on what
 *   arrives and when.
 *
 * ## Two knobs
 *
 * `reactivity` is how much. `attack` is how quickly the speeds follow, and how
 * brightly the hits show.
 */

// --- drive ------------------------------------------------------------------

/** Seconds a band's drive takes to rise and fall, at `attack` 1 and at 0. */
const RISE_SHARP = 0.07;
const RISE_SOFT = 0.4;
const FALL_SHARP = 0.38;
const FALL_SOFT = 1.4;

// --- presence ---------------------------------------------------------------

/** Seconds. Longer than a bar, so nothing in a bar can be seen in it. */
const PRESENCE_RISE = 1.8;
const PRESENCE_FALL = 3;
const TIDE_TAU = 1.2;

// --- hits -------------------------------------------------------------------

/** Seconds a hit takes to light up, and the beats it takes to fade. */
const HIT_RISE_SHARP = 0.035;
const HIT_RISE_SOFT = 0.25;
const KICK_RING = 0.6;
const SNARE_RING = 0.5;
/** The beat those are taken against: bounded, and assumed when there is none. */
const BEAT_MIN = 0.34;
const BEAT_MAX = 0.8;
const BEAT_DEFAULT = 0.5;
const BEAT_TAU = 1.5;
/** Curve on a hit's size. Over 1, so ghost notes stay ghosts. */
const HIT_CURVE = 1.6;

// --- speeds -----------------------------------------------------------------

/** Added to the camera's flight and turn. */
const FLIGHT_BASS = 1.9;
const FLIGHT_PRESENCE = 0.35;
const SPIN_MIDDLE = 1.0;
const SPIN_PRESENCE = 0.3;
/** Added to every rate the effects turn and travel at. */
const PACE_BASS = 1.2;
const PACE_PRESENCE = 0.25;

/**
 * How much faster and slower the bass makes the composition's own drift: the
 * layers' pans and zooms and every distortion that runs on the plain clock.
 * Around its usual rate and not on top of it, so a loud track is not simply a
 * faster one, and never to a standstill.
 */
const SWAY_BASS = 3;
const USUAL_TAU = 4;
const SWAY_SLOWEST = -0.65;
const SWAY_FASTEST = 1.4;

/** The flat composition's own camera: a slow wandering path around the centre,
 *  in radians of it per second, idling and with the bass up. */
const GLIDE_IDLE = 0.16;
const GLIDE_PRESENCE = 0.22;
const GLIDE_BASS = 1.5;
/** How far from the centre that path goes, as a share of the frame's height, and
 *  how much each layer breathes along it. */
const GLIDE_REACH = 0.016;
const GLIDE_BREATH = 0.03;

/** Trail zoom and turn per frame, on a buffer that keeps what it is given: a
 *  stream outward that quickens, not a picture that swells. */
const TRAIL_BASS = 0.013;
const TRAIL_PRESENCE = 0.003;
const TURN_MIDDLE = 0.0024;
const TURN_PRESENCE = 0.0014;
/** Bars between the trail's changes of direction, and seconds one takes. */
const TURN_BARS = 16;
const TURN_TAU = 3;

// --- light, colour and ink --------------------------------------------------

const CHROMA_TREBLE = 0.2;
const CHROMA_TIDE = 0.35;
const HUE_TIDE = 0.03;
/** Turns of hue the walk covers in a bar with the melody fully up. */
export const HUE_PER_BAR = 0.005;
/**
 * How far that walk may get from the page's own hue, in turns. It turns round at
 * the ends instead of wrapping, so the colour it keeps coming back through is
 * the printed one. `colorFidelity` scales what survives of it downstream.
 */
export const HUE_RANGE = 0.1;
const BLOOM_DEPTH = 0.5;
/** The whole frame's brightness, which is the one that always shows: most
 *  presets run no bloom to deepen. Taken around its own last few seconds, so
 *  drums are seen and the picture is no brighter for being played to. A strong
 *  hit is about a twentieth, half of what counts as a flash, and it passes the
 *  governor's exposure limit after the limiter on `luma`. The bounds below,
 *  up by one and down by half of it, keep every swing under that line. */
const EXPOSURE_DEPTH = 0.4;
const EXPOSURE_MOST = 0.06;
const VIGNETTE_DEPTH = 0.08;
const TRAIL_DEPTH = 0.3;

/** What the press may be lifted by from zero, which is the one place the music
 *  may bring in something the preset did not ask for. The plates drift with the
 *  melody and do not slip on a drum: a slipping plate is a moving picture. */
const MISREG_TIDE = 0.3;
const BLEED_KICK = 0.35;
const KRACKLE_ACCENT = 0.45;

/** How much deeper the distortions a preset already runs may go, on presence
 *  alone. The mirror is given its own headroom, since past 1 it is broken. */
const SHAPE_DEPTH = 0.5;
const FOLD_DEPTH = 0.45;

// --- structure --------------------------------------------------------------

/** How the music's own loudness sets how far everything travels. A power law,
 *  because the quantity is a ratio: a halving and a doubling are the same size
 *  of event. Slow, so it is a chorus and not a drum fill. */
const DYNAMICS_TAU = 2;
const DYNAMICS_EXPONENT = 0.55;
const DYNAMICS_MIN = 0.4;
const DYNAMICS_MAX = 1.35;

/** Minimum real seconds between drops. */
const ARRIVAL_GAP = 15;

/**
 * A breakdown and what follows it. While the bottom is out of the music every
 * speed eases down, over a couple of seconds, to this share less than it was.
 * When the bass comes back they let go at once and run over for a moment. It is
 * the pull and release the track is making, made with speed alone.
 */
const HUSH_DEPTH = 0.5;
const HUSH_RISE = 1.8;
const HUSH_FALL = 0.12;
const SURGE = 0.6;
const SURGE_RISE = 0.12;
const SURGE_FALL = 1.6;

/** The accent: a burst of ink where the music turns a corner, which is a new
 *  section or a drop and never just a loud hit. A section's is a little under. */
const ACCENT_SECTION = 0.75;
const ACCENT_ATTACK = 0.05;
const ACCENT_RELEASE = 0.6;
const ACCENT_OPEN = 0.02;

/** How much of its *own* motion the composition gives up while the music is
 *  carrying the frame. Whatever moves most is what the eye thinks is in charge. */
const HANDOVER = 0.45;
const HANDOVER_TAU = 1.2;
/** Every channel, for the trace in `audioTrace.ts` and nothing else. */
export interface AudioChannels {
  dynamics: number;
  /** How open `attack` is. */
  sharp: number;
  /** The two cues, on the one frame they fire. */
  section: number;
  arrival: number;
  bass: number;
  middle: number;
  treble: number;
  presence: number;
  tide: number;
  kick: number;
  snare: number;
  accent: number;
  hush: number;
  surge: number;
  luma: number;
  hue: number;
  glideX: number;
  glideY: number;
  handover: number;
}

export class AudioBinding {
  private bass = 0;
  private bassUsual = 0;
  private middle = 0;
  private treble = 0;
  private presence = 0;
  private tide = 0;
  private luma = 0;
  private lumaUsual = 0;
  private readonly kick = new Drum();
  private readonly snare = new Drum();

  private sharp = 1;
  private lift = 0;
  private beat = BEAT_DEFAULT;

  /** Where the flat camera is along its path, in radians. Only ever forward. */
  private along = 0;
  private hue = 0;
  private hueDirection = 1;
  /** Which way the trail turns, eased between -1 and 1. */
  private turn = 1;
  private turnTo = 1;
  private turnBlock = -1;

  private dynamics = 1;
  private sectionCue = 0;
  private arrivalCue = 0;
  private sinceArrival = ARRIVAL_GAP;

  private accent = 0;
  private accentPeak = 0;
  /** Whether the safety governor let the current accent reach the highlights. */
  private accentFlash = false;

  /** How far into a breakdown the picture has settled, and the release out of
   *  one. See `HUSH_DEPTH`. */
  private hush = 0;
  private surge = 0;
  private surgeCharge = 0;

  private handover = 0;

  private readonly glideOut = { x: 0, y: 0, overscan: 1 };
  private readonly exported: AudioChannels = {
    dynamics: 1,
    sharp: 1,
    section: 0,
    arrival: 0,
    bass: 0,
    middle: 0,
    treble: 0,
    presence: 0,
    tide: 0,
    kick: 0,
    snare: 0,
    accent: 0,
    hush: 0,
    surge: 0,
    luma: 0,
    hue: 0,
    glideX: 0,
    glideY: 0,
    handover: 0,
  };

  /** Read by the trace. Mutated in place and handed out by reference. */
  get channels(): AudioChannels {
    const out = this.exported;
    out.dynamics = this.dynamics;
    out.sharp = this.sharp;
    out.section = this.sectionCue;
    out.arrival = this.arrivalCue;
    out.bass = this.bass;
    out.middle = this.middle;
    out.treble = this.treble;
    out.presence = this.presence;
    out.tide = this.tide;
    out.kick = this.kick.value;
    out.snare = this.snare.value;
    out.accent = this.accent;
    out.hush = this.hush;
    out.surge = this.surge;
    out.luma = this.luma;
    out.hue = this.hue;
    out.glideX = this.glide.x;
    out.glideY = this.glide.y;
    out.handover = this.handover;
    return out;
  }

  /** The band driving the speeds just now, for the tuning panel. */
  get leading(): string {
    const top = Math.max(this.bass, this.middle, this.treble);
    if (top < 0.1) return this.presence > 0.05 ? "presence" : "";
    return top === this.bass ? "bass" : top === this.middle ? "middle" : "treble";
  }

  /**
   * The scale one layer of the flat composition is drawn at. Follows the camera
   * along its path, each layer a little behind the last, so the stack has depth
   * as it goes. Only ever upward, so no layer pulls its own edge into frame.
   */
  pulse(shardId: number): number {
    const phase = this.along * 0.6 - (Math.abs(shardId) % 6) * 0.7;
    return 1 + GLIDE_BREATH * this.presence * 0.5 * (1 - Math.cos(phase));
  }

  /**
   * Where the camera is, in fractions of the frame's height, and the overscan
   * that keeps a layer's edge out of shot: a move of `r` is covered by a scale
   * of `1 + 2r`. Two unrelated rates, so the path does not visibly repeat.
   */
  get glide(): { x: number; y: number; overscan: number } {
    const reach = GLIDE_REACH * this.presence;
    this.glideOut.x = reach * Math.sin(this.along);
    this.glideOut.y = reach * 0.7 * Math.sin(this.along * 0.618);
    this.glideOut.overscan = 1 + 2.5 * reach;
    return this.glideOut;
  }

  /** Gains on the spatial camera's flight and turn. */
  get flight(): number {
    return (1 + FLIGHT_PRESENCE * this.presence + FLIGHT_BASS * this.bass) * this.tension;
  }

  get spin(): number {
    return (1 + SPIN_PRESENCE * this.presence + SPIN_MIDDLE * this.middle) * this.tension;
  }

  /** How far the drift's rate is from its own just now, as a share of it. */
  get sway(): number {
    const wanted = (1 + SWAY_BASS * (this.bass - this.bassUsual)) * this.tension - 1;
    return Math.min(SWAY_FASTEST, Math.max(SWAY_SLOWEST, wanted));
  }

  /** Gain on every rate the effects turn and travel at. All of those are
   *  integrated, so a gain on one bends a motion and cannot jump it. */
  get pace(): number {
    return (1 + PACE_PRESENCE * this.presence + PACE_BASS * this.bass) * this.tension;
  }

  /** A new section, as large as `reactivity` allows, on the one frame it is
   *  heard. Spent by the director on what no parameter can express. */
  get section(): number {
    return this.sectionCue;
  }

  /** A drop, on the frame it lands. A second channel and not a larger section,
   *  because it is resolved to a frame and can be hit. */
  get arrival(): number {
    return this.arrivalCue;
  }

  /** What the composition should multiply its *own* rates by while the music is
   *  carrying the frame. */
  get autonomy(): number {
    return 1 - HANDOVER * this.handover;
  }

  /** Whether `applyPost` would do anything. A run that is not listening is an
   *  exact identity on the post chain. */
  get active(): boolean {
    return (
      this.hue !== 0 ||
      this.presence > 0.001 ||
      this.bass > 0.001 ||
      this.middle > 0.001 ||
      this.treble > 0.001 ||
      this.tide > 0.001 ||
      this.luma > 0.001 ||
      this.lumaUsual > 0.001 ||
      this.accent > 0.001 ||
      this.kick.value > 0.001 ||
      this.snare.value > 0.001
    );
  }

  /**
   * Fold one analysed frame in. Real `dt`, always: the music does not follow the
   * speed control. A missing frame, a silent room and a reactivity of 0 are the
   * same case, in which everything settles.
   */
  update(
    frame: AudioFrame | null,
    reactivity: number,
    attack: number,
    lift: number,
    dt: number,
    safety: SafetyGovernor
  ): void {
    const depth = clamp01(reactivity);
    const live = frame !== null && !frame.silent && depth > 0 ? frame : null;
    this.sharp = clamp01(attack);
    this.lift = clamp01(lift);

    this.trackDynamics(live, depth, dt);
    const travel = depth * this.dynamics;
    if (live && live.locked && live.bpm > 0) {
      const wanted = Math.min(BEAT_MAX, Math.max(BEAT_MIN, 60 / live.bpm));
      this.beat += (wanted - this.beat) * coefficient(dt, BEAT_TAU);
    }

    this.trackDrive(live, travel, dt);
    this.trackHits(live, travel, dt);
    this.trackAccent(dt, safety);
    this.trackBreak(live, depth, dt);
    this.trackTurn(live, dt);

    // One limiter over everything that can brighten the frame, and nothing
    // downstream may opt out of it.
    this.luma = safety.clampAudioDrive(
      clamp01(
        0.4 * this.presence + 0.15 * this.bass + 0.3 * this.kick.value + 0.15 * this.snare.value
      ),
      dt
    );
    this.lumaUsual += (this.luma - this.lumaUsual) * coefficient(dt, USUAL_TAU);
    this.handover += (this.presence - this.handover) * coefficient(dt, HANDOVER_TAU);
  }

  private trackDrive(live: AudioFrame | null, travel: number, dt: number): void {
    const soft = 1 - this.sharp;
    const rise = RISE_SHARP + (RISE_SOFT - RISE_SHARP) * soft;
    const fall = FALL_SHARP + (FALL_SOFT - FALL_SHARP) * soft;
    const drive = (value: number, ratio: number) =>
      follow(value, live ? clamp01(excess(ratio) * travel) : 0, dt, rise, fall);
    this.bass = drive(this.bass, live?.bass ?? 1);
    this.bassUsual += (this.bass - this.bassUsual) * coefficient(dt, USUAL_TAU);
    this.middle = drive(this.middle, live?.middle ?? 1);
    this.treble = drive(this.treble, live?.treble ?? 1);

    // There being music at all counts for most of this, and its level for the
    // rest, so a quiet passage is still accompanied.
    const wanted = live ? clamp01((0.55 + 0.6 * live.level) * travel) : 0;
    this.presence = follow(this.presence, wanted, dt, PRESENCE_RISE, PRESENCE_FALL);
    const melody = live ? clamp01(0.7 * live.mid + 0.3 * live.lowMid) * travel : 0;
    this.tide += (melody - this.tide) * coefficient(dt, TIDE_TAU);

    if (this.presence > 0.001) {
      this.along +=
        (GLIDE_IDLE + GLIDE_PRESENCE * this.presence + GLIDE_BASS * this.bass) *
        this.tension *
        dt;
    }
    // The colour walks at the melody's pace, so a held chord carries it and a
    // drum break leaves it where it is.
    this.hue += (HUE_PER_BAR * this.tide * this.hueDirection * dt) / (this.beat * BEATS_PER_BAR);
    if (Math.abs(this.hue) >= HUE_RANGE) {
      this.hue = Math.sign(this.hue) * HUE_RANGE;
      this.hueDirection = -this.hueDirection;
    }
  }

  private trackHits(live: AudioFrame | null, travel: number, dt: number): void {
    const gain = travel * this.sharp;
    if (live && live.hitLow > 0) this.kick.strike(Math.pow(live.hitLow, HIT_CURVE) * gain);
    if (live && live.hitMid > 0) this.snare.strike(Math.pow(live.hitMid, HIT_CURVE) * gain);
    const rise = HIT_RISE_SHARP + (HIT_RISE_SOFT - HIT_RISE_SHARP) * (1 - this.sharp);
    this.kick.advance(dt, rise, KICK_RING * this.beat);
    this.snare.advance(dt, rise, SNARE_RING * this.beat);
  }

  private trackDynamics(live: AudioFrame | null, depth: number, dt: number): void {
    const wanted = live ? Math.pow(live.loudness, DYNAMICS_EXPONENT) : 1;
    this.dynamics +=
      (Math.min(DYNAMICS_MAX, Math.max(DYNAMICS_MIN, wanted)) - this.dynamics) *
      coefficient(dt, DYNAMICS_TAU);

    this.sectionCue = 0;
    this.arrivalCue = 0;
    this.sinceArrival += dt;
    if (!live) return;

    // Whole or not at all. How different the new section is says how sure the
    // reactor was, not how much of it to show.
    if (live.section) this.sectionCue = depth;
    if (live.drop > 0 && this.sinceArrival >= ARRIVAL_GAP) {
      this.sinceArrival = 0;
      this.arrivalCue = clamp01(live.drop) * depth;
    }
    if (this.sectionCue > 0 || this.arrivalCue > 0) {
      // The music has moved on: every drum is new again, and the trail turns
      // the other way.
      this.kick.refresh();
      this.snare.refresh();
      this.turnTo = -this.turnTo;
    }
  }

  /** The trail changes direction with the phrase as well as with the section, so
   *  a long steady passage is not one long spiral. */
  private trackTurn(live: AudioFrame | null, dt: number): void {
    if (live?.locked) {
      const block = Math.floor(live.barCount / TURN_BARS);
      if (this.turnBlock >= 0 && block !== this.turnBlock) this.turnTo = -this.turnTo;
      this.turnBlock = block;
    }
    this.turn += (this.turnTo - this.turn) * coefficient(dt, TURN_TAU);
  }

  private trackBreak(live: AudioFrame | null, depth: number, dt: number): void {
    this.hush = follow(this.hush, live?.inBreak ? depth : 0, dt, HUSH_RISE, HUSH_FALL);
    this.surgeCharge = Math.max(this.surgeCharge * Math.exp(-dt / SURGE_FALL), this.arrivalCue);
    this.surge = follow(this.surge, this.surgeCharge, dt, SURGE_RISE, SURGE_FALL);
  }

  /** What a breakdown and its release multiply every speed by. */
  private get tension(): number {
    return (1 - HUSH_DEPTH * this.hush) * (1 + SURGE * this.surge);
  }

  private trackAccent(dt: number, safety: SafetyGovernor): void {
    this.accentPeak *= Math.exp(-dt / ACCENT_RELEASE);
    const open = this.sharp > ACCENT_OPEN;
    const size = Math.max(ACCENT_SECTION * this.sectionCue, this.arrivalCue);
    if (size > 0 && open) {
      this.accentPeak = Math.max(this.accentPeak, clamp01(size) * this.sharp);
      // The krackle reaches the highlights, so it is a flash like any other and
      // the governor answers it. Refused, this one is not drawn.
      this.accentFlash = this.lift > 0 && safety.requestFlash();
    }
    this.accent +=
      (this.accentPeak - this.accent) *
      coefficient(dt, this.accentPeak > this.accent ? ACCENT_ATTACK : ACCENT_RELEASE);
  }

  /**
   * The audio pass over the post chain. Runs after the cycler and before
   * `Wander.settle`, so the music deepens whatever the other passes arrived at
   * and the trail-against-symmetry governor still has the last word.
   *
   * Read it as the rule at the top of the file: speeds from the drives, depths
   * from presence, light and ink from the hits.
   */
  applyPost(post: PostParams): void {
    if (!this.active) return;

    // The trail. A turn compounds down it into an arc, which a mirror draws in
    // every wedge at once, so it stands down as the fold comes up.
    post.feedbackScale += TRAIL_BASS * this.bass + TRAIL_PRESENCE * this.presence;
    post.feedbackRotate +=
      this.turn *
      (TURN_MIDDLE * this.middle + TURN_PRESENCE * this.presence) *
      (1 - clamp01(post.kaleido));
    post.feedbackAmount *= 1 + TRAIL_DEPTH * this.presence;

    // Light and colour.
    const lit = EXPOSURE_DEPTH * (this.luma - this.lumaUsual);
    post.exposure *= 1 + Math.max(-EXPOSURE_MOST / 2, Math.min(EXPOSURE_MOST, lit));
    post.bloom *= 1 + BLOOM_DEPTH * this.luma;
    post.vignette += VIGNETTE_DEPTH * this.luma;
    post.hueShift += this.hue + HUE_TIDE * this.tide;
    post.chroma *=
      1 + CHROMA_TIDE * this.tide + CHROMA_TREBLE * this.treble;

    // Ink.
    if (this.lift > 0) {
      post.misreg = clamp01(post.misreg + MISREG_TIDE * this.lift * this.tide);
      // A bleed darkens the frame, so it is held under the limiter's own value.
      post.bleed = clamp01(
        post.bleed + BLEED_KICK * this.lift * Math.min(this.kick.value, this.luma)
      );
      if (this.accentFlash) {
        post.krackle = clamp01(post.krackle + KRACKLE_ACCENT * this.lift * this.accent);
      }
    }

    // The distortions, every one of which is 0 unless a preset asked for it. The
    // music may deepen a warp the piece is running and may never bring one in,
    // and it does so over seconds: a warp that follows a drum is a flinch. Not
    // droste, tunnel or julia, which decide what the frame *is*.
    const deeper = 1 + SHAPE_DEPTH * this.presence;
    post.bulge *= deeper;
    post.twist *= deeper;
    post.ripple *= deeper;
    post.pond *= deeper;
    post.warp *= deeper;
    post.disperse *= deeper;
    const fold = clamp01(post.kaleido);
    post.kaleido = fold + fold * (1 - fold) * FOLD_DEPTH * this.presence;
  }

  reset(): void {
    this.bass = 0;
    this.bassUsual = 0;
    this.middle = 0;
    this.treble = 0;
    this.presence = 0;
    this.tide = 0;
    this.luma = 0;
    this.lumaUsual = 0;
    this.kick.reset();
    this.snare.reset();
    this.sharp = 1;
    this.lift = 0;
    this.beat = BEAT_DEFAULT;
    this.along = 0;
    // Back to the page's own colour, which is where a run starts.
    this.hue = 0;
    this.hueDirection = 1;
    this.turn = 1;
    this.turnTo = 1;
    this.turnBlock = -1;
    this.dynamics = 1;
    this.sectionCue = 0;
    this.arrivalCue = 0;
    this.sinceArrival = ARRIVAL_GAP;
    this.accent = 0;
    this.accentPeak = 0;
    this.hush = 0;
    this.surge = 0;
    this.surgeCharge = 0;
    this.accentFlash = false;
    this.handover = 0;
  }
}
