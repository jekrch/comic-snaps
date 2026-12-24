/**
 * Live audio analysis — bands, onsets, and a phase-locked beat grid.
 *
 * Phase 0 of `docs/visualizer-audio-plan.md`: this produces features and binds
 * nothing. The engine pulls a frame per drawn frame and the tuning panel draws
 * the meters; the composition does not read any of it yet. That separation is
 * deliberate — feature extraction is the only part of this feature with a
 * verifiable right answer, and tuning bindings on top of a detector that is not
 * locking wastes the work twice.
 *
 * Two properties the rest of the engine depends on:
 *
 * - **Inert until asked.** Constructing this object opens nothing. No
 *   `AudioContext`, no permission prompt, no device access happens before
 *   `start()`, which is only ever reached from an explicit gesture. A run that
 *   never asks is byte-for-byte the run it was before this file existed.
 * - **Real seconds, not clock seconds.** Every time constant here is wall
 *   clock. A viewer watching at 2× is still hearing the music at 1×, so none of
 *   this may follow the speed control the way the composition does.
 *
 * It also draws from no rng, so a seeded run stays reproducible from its seed
 * for as long as nothing is bound — and once things are bound, the seed still
 * reproduces the *configuration*. The music is not in the seed.
 */

/** Where the audio is coming from. Never serialised into a URL or a config —
 *  see the note on `start()`. */
import { SoundChange } from "./soundChange";
import { TAP_BUFFER, TAP_HOP, TAP_NAME, TAP_PROCESSOR } from "./audioTap";
import { Tempogram } from "./tempogram";

export type AudioSource = "mic" | "display";

/** One capturable input, as offered to the picker. */
export interface AudioInput {
  deviceId: string;
  label: string;
}

export type AudioStatus =
  | "off"
  | "requesting"
  | "listening"
  /** The user said no, or dismissed the prompt. */
  | "denied"
  /** Display capture was granted, but without an audio track. */
  | "silent-share"
  /** No Web Audio, or no `mediaDevices`. */
  | "unsupported"
  | "error";

/**
 * One frame of features. Mutated in place and handed out by reference, the way
 * `VizPhases` already is: a frame is consumed within the tick that produced it,
 * and a per-frame allocation on the hot path buys nothing.
 */
export interface AudioFrame {
  /** Broadband, normalised against recent history. */
  level: number;
  /** True on the one frame the music is judged to have moved on to a different
   *  section, with `change` the evidence. See `soundChange.ts`. */
  section: boolean;
  change: number;
  /**
   * How loud the last fifth of a second is against the last twenty-five, as an
   * amplitude ratio. 1 is "as loud as this run has been"; a chorus reads above
   * it and a breakdown below.
   *
   * The one figure here that is deliberately *not* range-normalised, and see
   * `trackLoudness` for why everything else is and this must not be.
   */
  loudness: number;
  /** Per-band, normalised and envelope-followed. All 0..1. */
  low: number;
  lowMid: number;
  mid: number;
  high: number;
  /**
   * Rectified spectral flux in three bands, each scaled for display against its
   * own history, with the adaptive threshold each is tested against beside it.
   *
   * Three rather than one because a single sum over the spectrum is dominated by
   * whichever region covers the most bins — a hat spread over three hundred of
   * them and a kick occupying seven arrive at wildly different sizes, and one
   * median threshold can only ever be tuned for whichever of them is bigger.
   * Split, a kick, a snare and a hat are three independent event streams.
   */
  fluxLow: number;
  fluxMid: number;
  fluxHigh: number;
  fluxLowThreshold: number;
  fluxMidThreshold: number;
  fluxHighThreshold: number;
  /** The loudest of the three against its own threshold, for anything that
   *  wants one number. */
  flux: number;
  fluxThreshold: number;
  /** An onset fired on this frame, past the refractory period. */
  onset: boolean;
  /** How far over threshold it was, 0..1. Zero on frames with no onset. */
  onsetStrength: number;
  /**
   * The same three streams the flux bands already detect independently, kept
   * independent all the way out — §3.3 of `docs/visualizer-audio-attribution.md`.
   *
   * `onset` above is the *maximum* over these, and until this existed it was the
   * only thing that left this object. Three separate detectors were being run,
   * with their own medians, their own decaying peaks and their own refractory
   * periods, and then averaged into one boolean one function call before use —
   * so a kick, a snare and a hat arrived at the composition as the same event and
   * nothing downstream could tell which had happened.
   *
   * Note that these are *not* subject to the global refractory `onset` is: that
   * exists so the tempo histogram does not read a kick and the snare on top of it
   * as a triplet, which is a property of the histogram rather than of the music.
   * A binding that wants the kick and the snare separately wants both.
   */
  onsetLow: boolean;
  onsetMid: boolean;
  onsetHigh: boolean;
  strengthLow: number;
  strengthMid: number;
  strengthHigh: number;
  /**
   * How big the hit each band is in the middle of has turned out to be, 0..1
   * against that band's recent peaks, and 0 between hits.
   *
   * `strength` is taken on the frame the threshold was crossed, which is the
   * foot of the attack: a kick goes on rising for several frames after it, so a
   * soft one and a hard one cross at about the same height. This follows the
   * attack to its top, over `HIT_WINDOW`, and is what tells them apart.
   */
  hitLow: number;
  hitMid: number;
  hitHigh: number;
  /**
   * Each band's amplitude against its own last few seconds. 1 is ordinary for
   * this music, below about 0.7 is quiet and above about 1.3 is loud, which is
   * MilkDrop's scale. Unsmoothed and unbounded: a kick reads 3 or more.
   */
  bass: number;
  middle: number;
  treble: number;
  /**
   * A mid-band onset landing on beat two or four, 0 on every other frame — the
   * backbeat, and the most legible pattern in nearly all popular music.
   *
   * Every ingredient of this has existed since phase 0: the bar loop knows where
   * beat one is, and `flux[1]` knows when the snare hit. There was simply no path
   * between the two facts. See `BACKBEAT_WINDOW`.
   */
  backbeat: number;
  /** How consistently backbeats have been landing where the bar says they
   *  should, 0..1. A binding gates on this the way tempo-locked ones gate on
   *  `confidence` — material in 3, or with no snare, never raises it. */
  backbeatConfidence: number;
  /** Monotonic count of onsets. A reader running on its own rAF — the tuning
   *  panel's meters — can miss the single frame `onset` is true on, but it
   *  cannot miss a number changing. */
  onsetCount: number;
  /** Continuous position between beats, 0..1. Free-runs when unlocked. */
  beatPhase: number;
  /** Monotonic. This is what replaces the fixed grid in phase 1. */
  beatCount: number;
  /** Real seconds until the next predicted beat. What the fade lead reads. */
  nextBeatIn: number;
  bpm: number;
  /** How much to believe `bpm`, `beatPhase` and `beatCount`, 0..1. */
  confidence: number;
  /**
   * Position through the bar, 0 at the downbeat — phase-locked to the beat grid
   * and slid, never stepped, toward whichever beat the downbeat detector picks.
   *
   * Published here rather than derived downstream from `beatCount % 4` because
   * only this object knows where beat one is, and a consumer computing its own
   * bar position lands on whatever beat the lock happened to start on.
   */
  barPhase: number;
  /** Monotonic count of bars, incrementing on the downbeat. */
  barCount: number;
  /** How far the strongest of the four beat positions leads the others, 0..1.
   *  At 0 the bar is still a valid four-beat cycle, just not aligned. */
  downbeatConfidence: number;
  /**
   * How transient-like the material is, 0..1 — a second confidence, and
   * deliberately independent of the first.
   *
   * `confidence` asks whether the tempo histogram has a peak in it, and answers
   * 0 for ambient, drone and anything without a percussive attack. Those have
   * perfectly good dynamics and no beat, so gating everything on `confidence`
   * gives them nothing. Tempo-locked bindings gate on `confidence`; energy
   * bindings gate on this; nothing gates on both.
   */
  clarity: number;
  /**
   * Whether the grid is worth following, with hysteresis — §3.7 of the
   * attribution document.
   *
   * Published rather than left to each consumer to derive, because three of them
   * were testing `confidence >= LOCK_THRESHOLD` independently and a single
   * threshold is the wrong shape for this decision. Material that hovers near it
   * — which is most real music through a room, as opposed to the synthetic
   * patterns every round of this feature has been tuned against — spends its time
   * crossing back and forth, and every crossing costs a 1.5s crossfade in the
   * binding and a 6s one in the tempo lock. The run then gets neither path
   * cleanly. Two thresholds cost two constants and remove the failure entirely.
   */
  locked: boolean;
  /**
   * How much busier the last half-bar is than the bars before it, 0..1 — a fill,
   * and the only *anticipatory* feature in the whole analysis.
   *
   * Everything else here reports what the music just did. A fill says what it is
   * about to do, which is what lets the composition arrive with a downbeat rather
   * than after it. Weighted toward the end of the bar, because a burst of onsets
   * at the top of one is a busy bar and a burst at the end of one is a run-up.
   */
  fill: number;
  /** The low band has been absent long enough to count as a breakdown. */
  inBreak: boolean;
  /**
   * The low band returning after a break of at least `BREAK_MIN`, 0 on every
   * other frame — the drop.
   *
   * The one moment a viewer scores the whole feature on, and the reason it is
   * detected here rather than from the section row's dynamics: that row compares
   * a 3s average against a 22s one and cannot resolve a drop to better than a few
   * seconds. This resolves it to a frame.
   */
  drop: number;
  /** Nothing is playing. Every binding falls back to the authored config. */
  silent: boolean;
}

function emptyFrame(): AudioFrame {
  return {
    level: 0,
    section: false,
    change: 0,
    loudness: 1,
    low: 0,
    lowMid: 0,
    mid: 0,
    high: 0,
    fluxLow: 0,
    fluxMid: 0,
    fluxHigh: 0,
    fluxLowThreshold: 0,
    fluxMidThreshold: 0,
    fluxHighThreshold: 0,
    flux: 0,
    fluxThreshold: 0,
    onset: false,
    onsetStrength: 0,
    onsetLow: false,
    onsetMid: false,
    onsetHigh: false,
    strengthLow: 0,
    strengthMid: 0,
    strengthHigh: 0,
    hitLow: 0,
    hitMid: 0,
    hitHigh: 0,
    bass: 1,
    middle: 1,
    treble: 1,
    backbeat: 0,
    backbeatConfidence: 0,
    onsetCount: 0,
    beatPhase: 0,
    beatCount: 0,
    nextBeatIn: 0,
    bpm: 0,
    confidence: 0,
    barPhase: 0,
    barCount: 0,
    downbeatConfidence: 0,
    clarity: 0,
    locked: false,
    fill: 0,
    inBreak: false,
    drop: 0,
    silent: true,
  };
}

// --- analysis constants -----------------------------------------------------

/** 2048 at 48kHz is a 43ms window and ~23Hz bins: fine enough to separate a
 *  kick from a bassline, short enough to still see a transient. */
const FFT_SIZE = 2048;
/**
 * Deliberately low. The node's own filter is symmetric, and §3.3 of the plan
 * needs an asymmetric one — fast attack, slow release — which is done here
 * instead. Leaving this high would add latency to the attack, which is the one
 * place in the chain latency is actually visible.
 */
const SMOOTHING = 0.2;

/** Hz. Kick and bass; body; melody and vocal presence; hats and air. */
const BAND_EDGES: readonly [number, number][] = [
  [20, 160],
  [160, 800],
  [800, 4000],
  [4000, 16000],
];
const BAND_COUNT = BAND_EDGES.length;

/**
 * Time constants for the adaptive floor and ceiling, in real seconds.
 *
 * Asymmetric in both directions: the ceiling jumps to a new peak instantly and
 * sags over a few seconds, the floor drops instantly and creeps back over
 * rather longer. So a sudden loud passage is immediately in range, and a long
 * loud passage does not gradually lift the floor until the quiet parts read as
 * silence.
 */
const CEILING_FALL = 3;
const FLOOR_RISE = 8;
/** Below this much range between floor and ceiling, refuse to normalise —
 *  otherwise the adaptive scale faithfully amplifies room tone to full scale
 *  and the composition dances to a refrigerator. */
const MIN_SPAN = 0.045;
/** Absolute broadband level under which nothing is playing at all. */
const SILENCE_LEVEL = 0.02;
/** How long it has to stay there before the run stops following it, and how
 *  long a return to sound takes to be believed. Asymmetric on purpose: dropping
 *  out is worth being sure about, coming back is not. */
const SILENCE_HOLD = 0.5;

/** Envelope follower, real seconds. Attack speed is what reads as
 *  "responsive"; release slowness is what stops the frame juddering. */
const ATTACK = 0.03;
const RELEASE = 0.25;

/**
 * The two averages relative loudness is the ratio of, in real seconds.
 *
 * The long one is the reference: twenty-five seconds means a chorus is measured
 * against the verse before it and the one before that, and it also means a piece
 * that never changes level reads 1 throughout — which is correct. This is a
 * *relative* loudness and its whole content is what the music just did.
 *
 * The short one is a passage rather than a moment, and that is a departure from
 * §3.2 of the reach document, which asks for a fifth of a second. At that length
 * the ratio is an event detector: a crash with a 1.4s tail dominates a 0.2s
 * window completely, so the figure swung by ±0.4 once every four bars and the
 * depth multiplier taken from it pumped on a period a viewer could count. What
 * this is for is the difference between a verse and a chorus, and a verse is
 * seconds long.
 */
const LOUD_SHORT = 1.2;
const LOUD_LONG = 25;
/** Real seconds before the ratio is believed in full. The long average is
 *  seeded from the short one when sound first arrives, so it starts at parity
 *  rather than at zero, and this fades the difference in over the first few
 *  seconds while the reference is still mostly the moment it was seeded in. */
const LOUD_SETTLE = 6;
/** How far the ratio may travel. Past these it is a source being switched, a
 *  track ending or a microphone being picked up, none of which is a dynamic. */
const LOUD_MIN = 0.35;
const LOUD_MAX = 2.5;

/**
 * The three bands flux is measured in, and the reason there are three.
 *
 * A single sum over the spectrum is dominated by whichever region covers the
 * most bins: a hat spread across three hundred of them and a kick occupying
 * seven produce fluxes that differ by two orders of magnitude, so one median
 * threshold can only ever be tuned for the larger. Split — and each divided by
 * its own bin count — a kick, a snare and a hat become three comparable event
 * streams, and the threshold that suits one suits all three.
 *
 * Note what is deliberately *not* done here. §3.1 of the reach document also
 * asks for per-bin whitening, dividing each bin by its own running maximum
 * before differencing. That is the right move on a linear spectrum and a no-op
 * on this one: `getByteFrequencyData` is already logarithmic, so a bin rising
 * 10dB contributes the same delta whether it sits at -80dBFS or -40. The
 * imbalance whitening exists to fix is the *linear* one, and it was fixed
 * before the data arrived. What is left is the bin-count imbalance above, which
 * whitening would not have touched.
 */
const FLUX_EDGES: readonly [number, number][] = [
  [20, 200],
  [200, 2000],
  [2000, 10000],
];
const FLUX_BANDS = FLUX_EDGES.length;
/** Half-width of the maximum filter as a fraction of the bin's own frequency,
 *  and the cap on it in bins. See `maxFiltered` — 2.5% is a little over a
 *  vibrato's usual depth, which is what it has to cover. */
const FLUX_BANDWIDTH = 0.03;
const FLUX_MAX_RADIUS = 12;
/** Seconds of flux history the adaptive threshold is taken from. */
const FLUX_WINDOW = 1;
/**
 * Frames between recomputes of the median.
 *
 * The threshold tracks a second of history, so it has nothing to say that
 * changes within four frames — and a sort per frame on a phone that is already
 * giving up resolution is exactly the cost this feature must not add.
 */
const MEDIAN_EVERY = 4;
/**
 * How far the ceiling that onset *strength* is measured against decays, real
 * seconds.
 *
 * Strength cannot be taken from the detection threshold, which is what this
 * originally did. The threshold is a median over a second of flux, and a second
 * of flux is mostly frames with no onset in them — so the median is tiny, every
 * real hit clears it by two orders of magnitude, and every onset reported 1.0.
 * Measured: 79 of 79. Nothing downstream could tell a crash from a closed
 * hi-hat, which made the accent channel impossible and gave the whole feature a
 * single flat dynamic.
 *
 * Against a slowly-decaying peak instead, strength means "how big was this hit
 * compared with the biggest hits lately" — which is the question worth asking,
 * and the same adaptive move made everywhere else here. Eight seconds is long
 * enough to hold a chorus crash over the verse that follows it.
 */
const ONSET_CEILING_FALL = 8;
/** How far over the median counts as an event. */
const ONSET_SENSITIVITY = 1.7;
/** And an absolute floor under that, so a passage of near-zero flux cannot
 *  make its own noise into a beat. */
const ONSET_FLOOR = 0.0035;
/**
 * Minimum real seconds between onsets.
 *
 * The cheapest defence against double-triggering on one transient, and — not
 * incidentally — the first of the three photosensitivity defences (§5 of the
 * plan). It caps event rate at 10Hz before anything downstream sees it. That is
 * still inside the danger band on its own, which is why the safety governor
 * stays authoritative over anything that reaches the frame.
 */
const REFRACTORY = 0.1;
/** Seconds after an onset its size goes on being measured. The low band's attack
 *  is spread over most of the analysis window; past this it is the next note. */
const HIT_WINDOW = 0.06;
/** Seconds a band's biggest hit goes on being the measure of the others. Longer
 *  than `ONSET_CEILING_FALL`: that one is hunting for events and should adapt,
 *  this one is judging how hard they were and should remember. */
const HIT_CEILING_FALL = 20;
/** Seconds of its own past a band is compared with, and how much sooner than
 *  that it settles when a run has only just begun. */
const USUAL_TAU = 4;
const USUAL_SETTLE = 0.5;
/** How different the music has to be to be a new section, the fewest seconds
 *  between two of them, and how long one waits for a kick to land on. The gap is
 *  long because what a section triggers is every page on screen turning over. */
const SECTION_CHANGE = 1.3;
const SECTION_GAP = 20;
const SECTION_HOLD = 1;
/**
 * How the kick's share of the mid band is learned: quickly toward a kick that
 * brought less of it and slowly toward one that brought more, because more is
 * usually a snare on the same beat. And how much over that share is taken out.
 */
const SPILL_FALL = 0.5;
const SPILL_RISE = 0.04;
const SPILL_MARGIN = 1.4;

/**
 * Longest step the filters and the beat loop will take, real seconds.
 *
 * A backgrounded tab stops `requestAnimationFrame` and does not stop the audio
 * clock, so the first frame after one comes back can be a minute wide.
 * `AudioReactor.elapsed` is deliberately *not* clamped by this — an onset
 * timeline that quietly loses time is the bug this constant sits next to — but
 * every time constant here, and the `while (phase >= 1)` loop in `trackTempo`,
 * would rather see a tenth of a second than the truth. The grid is meaningless
 * across a gap that long in any case, and `stale` drops the lock a frame later.
 */
const MAX_STEP = 0.1;

/** The tempo range considered, in seconds per beat: 60–180 BPM. */
const MIN_PERIOD = 60 / 180;
const MAX_PERIOD = 60 / 60;
/** Seconds of onsets the tempo histogram is built from. */
const IOI_WINDOW = 8;
/** ~10ms per bin across the range, which is finer than the jitter. */
const IOI_BINS = 64;
/** Onsets needed in the window before any tempo is claimed at all. */
const MIN_ONSETS = 6;
/**
 * Which tempi are preferred when the evidence cannot choose, as a log-normal over
 * the period — and it is a tie-break far more often than it sounds.
 *
 * ## The evidence really is tied
 *
 * `FOLD` credits an interval's ×2 and ×4 readings equally, because from one gap
 * between two onsets there is genuinely no way to tell a beat from a half-beat, and
 * the original loop that only doubled did the same. So a hi-hat on the eighths — the
 * commonest thing in popular music — deposits identical mass at the beat and at
 * half-time, and the histogram comes out with two peaks of exactly the same height.
 * Measured on the bench at a true 128BPM: peaks at **129 and 64, both 1.00**.
 *
 * The right answer was being picked by the argmax scanning upward with a strict
 * `>`, so the lower bin won ties — that is, the faster tempo won, by an accident of
 * loop direction with nothing behind it. It happens to be right at 128 and it is
 * one asymmetry away from reading any ordinary track at half speed, which is not a
 * near miss: a grid at half time is wrong in a way a viewer names immediately.
 *
 * ## Centred at 125 rather than 120
 *
 * A little above the usual 120 for the arithmetic reason that the pairs this has to
 * separate are ×2 apart and a prior centred *between* them cannot separate anything.
 * 129 against 64 is decided well by either. What moves with the centre is the
 * harder pair — 172 against 86, whose geometric mean is 121.6, almost exactly on a
 * 120 centre and therefore almost exactly a tie again.
 *
 * One octave of spread, which is broad: at the edges of the tracked range this is
 * still worth 0.6, so it settles ties and reorders nothing that the evidence is
 * clear about. A tighter prior starts inventing tempi, which is the failure mode
 * `@audio/beat`'s autocorrelation estimator shows when its own 120BPM weighting
 * meets sparse material — it reports 122 for everything.
 *
 * ## Applied to the choice, not to the confidence
 *
 * The weighted histogram picks the bin; every figure that leaves this function —
 * the peak ratio behind `target`, the shoulders, the parabolic interpolation — is
 * read off the *raw* histogram at that bin. The prior is a statement about which
 * tempo is more likely a priori and not about how good the evidence is, and folding
 * it into the confidence would quietly rescale a gate that is tuned, making every
 * slow track read as less certain than a fast one.
 */
const TEMPO_CENTRE = 60 / 125;
const TEMPO_SPREAD = 1;
/** The prior per histogram bin, precomputed — the bins are fixed by `IOI_BINS` and
 *  the range, so this costs nothing per frame. */
const TEMPO_PRIOR = (() => {
  const width = (MAX_PERIOD - MIN_PERIOD) / IOI_BINS;
  const table = new Float32Array(IOI_BINS);
  for (let i = 0; i < IOI_BINS; i++) {
    const period = MIN_PERIOD + (i + 0.5) * width;
    const octaves = Math.log2(period / TEMPO_CENTRE) / TEMPO_SPREAD;
    table[i] = Math.exp(-0.5 * octaves * octaves);
  }
  return table;
})();
/**
 * How an inter-onset interval may relate to the beat, as `period = interval ×
 * ratio`, and how far each relation is believed.
 *
 * This replaces a loop that doubled the interval until it left the range, which
 * had two holes in it — and the first is a hole in the *evidence* rather than a
 * matter of degree:
 *
 * - **It could only multiply.** An interval longer than `MAX_PERIOD` failed the
 *   loop's condition on the first test and contributed nothing at all, so a
 *   1.2-second gap — a half note at 100BPM, a kick on one and three at 100, a
 *   bar of anything slow — was not weak evidence for a tempo, it was silently
 *   discarded. Everything sparse fell in that hole: the histogram was built
 *   entirely from material that plays *faster* than a beat, and material that
 *   plays slower than one could not reach `MIN_ONSETS` worth of usable
 *   intervals however long it ran. The divisors below are the fix.
 * A three-family — 1/3, 2/3, 4/3, 3/2 and 3, for triplets, swing and dotted
 * subdivisions — was added here at half weight and then removed, and the reason is
 * worth keeping. It made no difference to anything the bench can measure: every
 * pattern reads identically without it, *including* the one named for triplets. And
 * it had a measurable cost, letting the off-grid pattern take a false lock at 60fps
 * that it does not take without them. Three-based ratios deposit their mass exactly
 * between the duple multiples, which is a large region of the tracked range to
 * populate with votes for tempi nothing is playing, in exchange for a benefit no
 * measurement here could demonstrate.
 *
 * That is not a claim that triplets do not exist. It is that the bench's "triplet"
 * pattern puts its hats on the second and fourth sixteenth, which is duple, so
 * genuine triplet material has never been tested. Anyone re-adding these should
 * build the pattern first.
 *
 * Ordered slow-to-fast, which is only for reading. Nothing depends on it.
 */
const FOLD: readonly (readonly [number, number])[] = [
  /** The interval spans a whole bar of four. */
  [1 / 4, 0.5],
  /** Three beats. */
  [1 / 3, 0.5],
  /** Two beats — half-time, or a kick on one and three. */
  [1 / 2, 1],
  /** A beat and a half: a dotted beat. */
  [2 / 3, 0.5],
  /** The interval is the beat. */
  [1, 1],
  /** Three quarters of one: a dotted eighth. */
  [4 / 3, 0.5],
  /** Two thirds: one of a triplet pair. */
  [3 / 2, 0.5],
  /** An eighth. */
  [2, 1],
  /** A triplet eighth. */
  [3, 0.5],
  /** A sixteenth. */
  [4, 1],
  /** A thirty-second, which `REFRACTORY` only leaves reachable below 75BPM. */
  [8, 0.5],
];
/** Weak coupling: one spurious onset in a quiet passage should bend the grid
 *  slightly, not derail it. */
const PLL_PHASE_GAIN = 0.12;
const PLL_PERIOD_GAIN = 0.04;
/** How far the histogram has to disagree with the running period before the
 *  lock is abandoned and re-taken rather than nudged. */
const RELOCK_RATIO = 0.15;
/**
 * Tempogram confidence above which it owns the period outright, and the seconds the
 * running period takes to converge on it.
 *
 * The division of labour this settles is the one this file spent a long time not
 * making. A comb filter over a continuous onset function is the right instrument for
 * *how far apart* beats are: it is a windowed vote, it cannot have a spurious event
 * invent a periodicity, and on real music it is right where the inter-onset histogram
 * is not. A phase-locked loop is the right instrument for *where* a beat is, and a
 * poor one for the period — it integrates whatever the arrangement did on each onset,
 * and on a track with a syncopated bass line that bias walked the grid to 149.6
 * against a true 125 while a correct estimate sat unused.
 *
 * So above this threshold the tempogram sets the period, `lockPhase` stops touching
 * it, and the histogram's relock is left alone; below it everything falls back to what
 * it was, which is what keeps material the tempogram cannot read — and it says so, its
 * confidence is well calibrated — no worse off than before.
 *
 * ## The threshold was calibrated on material the tempogram finds easy
 *
 * This read 0.5 — a z of five — chosen across synthetic drum patterns, where every
 * correct reading scored 5.2 to 7.2 and the failures scored under 4.6. Real music
 * does not score like that. On the four reference tracks in `.claude/songs` the
 * tempogram is right, to within 0.3%, at z of 3.6 to 5.4, so the threshold rejected
 * three of the four and the grid was left to the phase loop and the histogram.
 *
 * That is the whole of the bug this constant is named in. `103bpm.wav` reported a
 * median **144.6BPM** — the "forty over" the meter was being blamed for — with a
 * tempogram sitting at 102.9 all the way through, correct and disbelieved.
 *
 * So the threshold is now set from the reference tracks rather than from the
 * patterns. `Tempogram`'s own `PEAK_FLOOR` has been recalibrated with it; against
 * those figures 0.3 is a z of about 3.5, which admits all four references and still
 * excludes a held pad by a wide margin. `COMB_RELEASE` is the hysteresis: a track
 * that hovers at the threshold must not hand the period back and forth, since every
 * handover is six seconds of `TempoLock` re-engaging.
 */
const COMB_TRUST = 0.3;
const COMB_RELEASE = 0.18;
const COMB_TAU = 1;
/**
 * How many seconds of disagreement it takes before the grid is handed to a
 * challenger — accumulated, not consecutive, and that distinction is the whole of
 * this constant's history.
 *
 * `RELOCK_RATIO` on its own makes any large disagreement an *instant* hard jump of
 * the period, which is right for a track change and wrong for everything else. A
 * histogram whose two octave peaks are near-tied — which `TEMPO_PRIOR` describes as
 * the ordinary case rather than the exceptional one — flips between them on the
 * evidence of a single onset, and each flip is a hard jump. Measured on the bench at
 * 12fps before the prior: 56 relocks across the run, 17 of them on one pattern.
 * `TempoLock` takes six seconds to engage, so a run relocking every second or two is
 * never in tempo whatever its mean BPM says.
 *
 * So a challenger must persist before it is believed. The first version of this
 * asked it to persist *consecutively* — a challenger had to keep agreeing with
 * itself, and any estimate that happened to agree with the running period wiped it
 * and restarted the clock. That deadlocks, and it deadlocked on the first real track
 * it saw. Reported from a 125BPM song: the histogram's own winner was **124 at full
 * score**, with 150 behind it at 0.76, and the grid was running at 149.6 and stayed
 * there. Because the two candidates are close, the peak alternates; every estimate
 * that landed on 150 agreed with the stuck period, cleared the challenger, and reset
 * the hold. The correct answer was in the histogram the whole time and the loop could
 * not reach it.
 *
 * A leaky integrator has no such state to lose. Disagreement adds seconds, agreement
 * subtracts them, and a challenger that is right more often than not accumulates
 * whatever the ordering — while a single spurious peak decays away without ever
 * getting close. It is also less code and one fewer constant: `RELOCK_AGREE`, the
 * self-agreement tolerance, measured inert on the bench and turned out to be the
 * mechanism of the bug.
 *
 * Measured in `elapsed` rather than in calls to `estimateTempo`, which runs on
 * onsets: a threshold counted in calls is four times stricter on a busy track than a
 * sparse one, which is the same trap `CONFIDENCE_TAU` fell into and the note in
 * `trackTempo` records.
 */
const RELOCK_HOLD = 1.5;
/**
 * How much of the phase loop's gain an onset gets for free, before the low band
 * has any say — the fix for §15's phase bias, and the floor that keeps it from
 * becoming a new failure of its own.
 *
 * ## The bias is arithmetic, not noise
 *
 * `lockPhase` corrects toward the nearest beat, so with hi-hats on the eighths
 * there are two onsets per beat, at grid phases δ and δ+0.5, and their
 * corrections are −δ and −(δ−0.5). The loop settles where those cancel:
 *
 *     −2δ + 0.5 = 0   →   δ = 0.25
 *
 * A quarter beat, every beat, on the commonest pattern in popular music — and
 * measured exactly there on the bench, which reports the music sitting on
 * sixteenth slots 0 and 8 while the detector reads 4 and 12. §15 of
 * `docs/visualizer-audio-attribution.md` describes this and defers it as not
 * worth trading tempo accuracy for. It is worth more than that section thought:
 * every bar-phase-dependent binding in the engine has been landing a sixteenth
 * off the beat, and a viewer reads sync from coincidence.
 *
 * ## Timing cannot break the tie, so it must not be asked to
 *
 * The reason the two attempts §15 records both failed — weighting by proximity to
 * the beat, in one term and then in both — is that they are attempts to extract
 * from the onset *times* an answer the times do not contain. Onsets at δ and δ+0.5
 * are symmetric; nothing about when they happened says which is the beat, and any
 * estimator built only on timing must either pick arbitrarily or sit between them,
 * which is what the 0.25 equilibrium is.
 *
 * What does say which is the beat is that one of them is a *kick*. So the phase
 * correction is weighted by how much low-band energy the onset carries, which is
 * the same cue `creditBeat` already finds the downbeat with, and the equilibrium
 * moves to
 *
 *     δ = 0.5 · w_hat / (w_kick + w_hat)
 *
 * — a tenth of a beat at the weights this floor produces, against a quarter.
 *
 * ## Why there is a floor at all
 *
 * Material with no kick in it would otherwise get no phase correction whatsoever
 * and never lock its phase to anything: a jazz trio, a solo piano, anything where
 * the low band is doing something other than marking the beat. The floor buys
 * those the loop they have today — the old equilibrium included, since with equal
 * weights this reduces to exactly the old behaviour — while material with a kick
 * gets the disambiguation. Low, because it is the *ratio* of the two weights that
 * moves the equilibrium and a generous floor flattens it back toward 0.25.
 */
const PHASE_LOW_FLOOR = 0.05;
/**
 * Real seconds without a low-band onset after which the material is treated as
 * having no kick, and the merged stream gets the phase loop back at full gain.
 *
 * A couple of beats at the slow end of the tempo range. Long enough that a bar
 * with the kick left out of it does not count as kickless — that is a fill, not a
 * change of instrumentation — and short enough that a passage which genuinely
 * drops the drums is followed rather than abandoned.
 */
const LOW_STALE = 2;
/** Seconds over which confidence follows the histogram, so it neither flickers
 *  nor holds a lock through a whole quiet passage. */
const CONFIDENCE_TAU = 1.5;
/** Where the histogram's peak ratio saturates. Below this it is noise. */
const PEAK_FLOOR = 0.12;
const PEAK_CEILING = 0.45;

/**
 * The other half of confidence: whether the grid *predicts the audio*.
 *
 * ## What the histogram cannot say
 *
 * `PEAK_FLOOR` and its ceiling measure how peaked the inter-onset histogram is,
 * which is a statement about the evidence and not about the grid built from it.
 * The two come apart exactly where it matters. Measured on the bench at a 30fps
 * cap with ±35% jitter on the frame length — an ordinary loaded post chain — the
 * patterns that still lock report their tempo to **0.05%** while the share of
 * frames past `LOCK_THRESHOLD` falls to 23%. The period is right the whole time.
 * Timing jitter smears one tempo's evidence across five histogram bins instead of
 * two, the peak ratio collapses, and the detector throws away an answer it has.
 *
 * So this asks the direct question: is there novelty where the grid says a beat is?
 *
 * ## One position per beat, because the null absorbs the subdivisions
 *
 * A plain share of novelty near the grid does not work, and the failure is
 * instructive enough to record: it is dominated by how *dense* the material is
 * rather than by whether the grid is right, because dense material has novelty
 * everywhere and a fixed share of it is always somewhere else. Measured across 1, 2
 * and 4 subdivisions per beat, the two best-locked patterns on the bench scored
 * lowest of everything at every setting.
 *
 * `PREDICT_PARTS` is 1, so what is compared is novelty near the beat against
 * novelty near the *off*-beat, and the subdivisions look after themselves: a hat on
 * a sixteenth is equally far from both and contributes to neither. Measured against
 * 2 and 4, one separates best — 0.27 against 0.05 for beat and non-beat material,
 * where four parts gives 0.12 against 0.06. The semantics are also the ones worth
 * having, since what it now asks is whether the beat carries more than the off-beat,
 * which is what makes a beat a beat.
 *
 * The anti-phase null fixes the density problem because whatever inflates one
 * inflates the other. A
 * transient is smeared over about 70ms by the analyser's own 2048-sample window —
 * over half the gap between sixteenths at 128BPM — so every blob bleeds past its
 * own subdivision, but it bleeds into the null equally and the difference keeps
 * only what is genuinely concentrated. Same argument as the shift test in
 * `scripts/audio-attribution.mjs`: the question is never how large a correlation
 * is, it is how much larger than the same correlation against a reference that
 * cannot be right.
 *
 * ## On the excess, and why this could not have been built before §18's phase fix
 *
 * The novelty is each band's flux *above its own threshold*, not the flux. Raw flux
 * is two or three frames of transient against thirty frames of floor — sustained
 * notes, decay tails, room — and that floor is uniform in phase, so it drags any
 * score back to chance: a locked four-on-the-floor measured 0.05 against 0.33 for a
 * held pad with no beat in it, which is not a weak signal but an inverted one.
 *
 * Even with that fixed, this read near zero on the material it should have scored
 * highest, and the reason was not this measure. The phase loop settled a quarter
 * beat early on anything with hats on the eighths, so at two subdivisions per beat
 * the grid was *maximally anti-aligned* and a score asking whether the grid
 * predicted the audio correctly answered no. Fixing the loop is what made this
 * measurable at all — worth remembering as a case where an honest instrument read
 * zero and the instrument was right.
 *
 * ## Why it is combined with `max` and cannot deadlock
 *
 * This score is meaningless until a grid exists — before a lock the period is
 * `DEFAULT_PERIOD` and arbitrary, so the score is near zero, and a confidence gated
 * on it alone could never rise far enough to acquire the lock that would make it
 * rise. The histogram has the opposite shape: it needs no grid and is fragile once
 * running. So the histogram *acquires* and this *holds*, and the larger of the two
 * wins — the same division `LOCK_THRESHOLD` and `LOCK_RELEASE` already make
 * between taking a lock and keeping one.
 */
const PREDICT_PARTS = 1;
/** Seconds of novelty the prediction is scored over. Long enough to span a bar at
 *  any tempo in range, so one empty beat does not read as a lost grid. */
const PREDICT_TAU = 4;
/**
 * Where the raw score is taken to mean nothing and where it saturates.
 *
 * The difference below cannot reach 1 and does not try to: a transient smeared over
 * 70ms bleeds into the null however well the grid is placed, so a well-locked grid
 * measures 0.2–0.6 rather than 0.9. Measured across the bench: material with a beat
 * in it scores 0.18–0.59 and material without one scores 0.00–0.06, at 60fps and
 * under ±35% frame jitter alike. The floor sits clear of the top of that second
 * range and the ceiling inside the first, for the same reason `PEAK_FLOOR` and
 * `PEAK_CEILING` exist — the useful range of a measure is not 0 to 1 just because
 * it is a ratio.
 */
const PREDICT_FLOOR = 0.1;
const PREDICT_CEILING = 0.3;

/**
 * Confidence above which the beat grid is worth following — the threshold §4.1
 * of the plan hands the composition's fixed grid back below.
 *
 * Measured rather than guessed, against synthetic material at 90/120/128/150
 * BPM. A steady pulse reaches 100% within about eight seconds and a jittery one
 * holds 80–98%; onsets at random intervals peak at 37% and settle near 28%, and
 * a pad with no transient in it never leaves 0%. Anywhere in the gap would do;
 * this sits nearer the noise so that a difficult track is followed rather than
 * abandoned, since the cost of a wrong lock is a grid slightly off the music
 * and the cost of no lock is the feature not running.
 */
export const LOCK_THRESHOLD = 0.55;
/**
 * Confidence the lock is *held* to once taken — §3.7 of
 * `docs/visualizer-audio-attribution.md`.
 *
 * A single threshold with a long crossfade either side of it is the worst
 * arrangement available for material that sits near it, and every measurement
 * behind the figure above was taken on synthetic patterns that do not. A real
 * track through a room dips whenever the drummer leaves a bar out, and each dip
 * cost a 1.5s fade out of the synthesised path, a 6s one out of the tempo lock,
 * and the same again coming back — so a track that crossed once every twenty
 * seconds spent most of its length in a smear that is neither path.
 *
 * Well below the take threshold, because the two decisions are genuinely
 * different: taking a lock on weak evidence puts the composition on a grid that
 * may be wrong, where holding one already taken merely rides out a passage the
 * detector cannot see through. The grid free-runs perfectly well across a bar
 * with nothing in it; that is what a phase-locked loop is for.
 */
export const LOCK_RELEASE = 0.3;

const DEFAULT_PERIOD = 0.5;


/**
 * The fill, and what it is measured on.
 *
 * A fill is a burst of activity *before a downbeat*, so this is a fast average of
 * the upper two flux bands against a slow one, weighted by how near the bar's end
 * the moment is. A burst at the top of a bar is a busy bar; the same burst at the
 * end of one is a run-up, and only the second is worth anticipating.
 *
 * On flux *energy* rather than on a count of onsets, which is what this measured
 * first and is worth recording as a dead end. Onset counting is defeated by the
 * global refractory: it caps the merged stream at 10Hz, so a half-bar window at
 * 128BPM holds about five events and gaining or losing one swings the figure by a
 * fifth. Measured over a run with a sixteenth-note fill in every eighth bar, the
 * ratio averaged 1.62 through the fills and 1.00 elsewhere — but ordinary bars
 * *peaked* at 2.25, above anything the fills reached, so no threshold separates
 * them. The energy in the same bands is continuous, is not rate-limited, and
 * carries the same information without being counted.
 */
const FILL_FAST_BARS = 0.2;
const FILL_SLOW_BARS = 2.5;
const FILL_RATIO = 1.25;
const FILL_CEILING = 2.1;
/** Where in the bar a fill starts counting, and where it counts in full. */
const FILL_FROM = 0.45;
const FILL_TO = 0.72;
/** Real seconds the fill follows its own measurement. Short — this is the one
 *  channel that has to be able to rise inside half a bar, since arriving late
 *  with an anticipation is worse than not having one. */
const FILL_TAU = 0.18;

/**
 * The breakdown and the drop: the bottom going away, and coming back.
 *
 * Measured on the low band alone, since a breakdown with a pad playing over it
 * barely moves the overall level, and as an amplitude against the song's own
 * usual low end. The range-normalised bands cannot be used here. They rescale
 * themselves to whatever is playing, so a few seconds into a real break the
 * room's hum is reported as a full bass.
 *
 * `LOW_GONE` and `LOW_BACK` are that ratio going down and coming up, apart so a
 * single stray kick does not chatter.
 */
const LOW_GONE = 0.3;
const LOW_BACK = 0.6;
/** Seconds the low end's level takes to fall, which carries it between kicks,
 *  and to learn what is usual. Usual is learned far more slowly while the bass
 *  is away, so a break stays one, but a song that has simply left its bass
 *  behind is not one for ever. */
const LOW_FALL = 0.3;
const LOW_USUAL = 8;
const LOW_USUAL_AWAY = 45;
/** Seconds of sound before there is a usual to have left. */
const LOW_WARMUP = 6;
/**
 * How long the low end must be gone, and how long the break must have lasted for
 * its end to be a drop — both in *bars*, with a floor in seconds for the
 * unlocked case.
 *
 * Bars rather than seconds, and that is not a refinement: fixed at 0.55s this
 * fired between the kicks. A kick on one and three at 128BPM leaves a 0.94s gap
 * and the low band's envelope release is 0.25s, so the detector called a
 * breakdown in the second half of every bar — measured, `inBreak` true for 10% of
 * a run with no breakdown anywhere in it. A break is "the bottom has been gone
 * for more than a bar", which is a musical duration, and at a bar and a tenth it
 * clears a kick on the downbeat alone with room to spare.
 *
 * The drop's minimum is two bars for the same reason it was ever a number: one
 * bar without a kick is a rest in the arrangement, and two is a section.
 */
const BREAK_HOLD_BARS = 1.1;
const BREAK_MIN_BARS = 2;
const BREAK_HOLD = 0.55;
const BREAK_MIN = 1.6;

/** Beats to a bar. Four is the overwhelmingly common answer and the only one
 *  anything here tries to find. */
export const BEATS_PER_BAR = 4;
/**
 * Bars of memory in the downbeat accumulators, and how far the winner must lead
 * the field before its lead is believed at all.
 *
 * Eight bars because the cue is statistical rather than per-event: any single
 * bar can have its loudest transient anywhere, and what identifies beat one is
 * that it is loudest *usually*.
 */
const DOWNBEAT_MEMORY = 8;
const DOWNBEAT_MARGIN = 0.06;
/** How much of the top band joins the kick in the cue. See `creditBeat`. */
const DOWNBEAT_AIR = 0.6;
/** Beats of evidence before the lead means anything. Four accumulators holding
 *  two credits each have a largest one by accident, and without this the
 *  detector announces a confident downbeat in its first bar and then spends the
 *  next twenty seconds walking away from it. */
const DOWNBEAT_EVIDENCE = BEATS_PER_BAR * 3;
/**
 * Real seconds for the bar phase to slide onto the detected downbeat.
 *
 * Slid, never stepped, and this is the whole reason the bar has a loop of its
 * own rather than being computed as `beatCount % 4` at the point of use. A
 * detector that changes its mind — which it does once or twice early in a track
 * and then not again — would otherwise move every bar-length gesture in the
 * composition to a different part of the bar between one frame and the next. At
 * six seconds the correction is spread over three bars at 120BPM and is below
 * the rate at which anything on the bar row moves anyway.
 */
const BAR_LOCK_TAU = 6;

/**
 * The backbeat, found the same way the downbeat is: statistically, per residue.
 *
 * The obvious implementation — test whether a mid-band onset lands near bar
 * phase 0.25 or 0.75 — was built first and does not work, for two reasons that
 * only measurement finds:
 *
 * - It depends on the bar being aligned to the *quarter*, and the bar's
 *   alignment comes from `creditBeat`, whose documented weakness is exactly the
 *   commonest pattern in popular music: a kick on one and three weights those two
 *   residues equally, `downbeatConfidence` stays at 0, and the bar loop then
 *   free-runs from whichever beat the lock happened to open on. Measured on
 *   synthetic 128BPM material with kick on 1/3 and snare on 2/4: 161 mid-band
 *   onsets, every one of them correctly placed, and *zero* backbeats credited.
 * - Even with the bar aligned, the snare arrives about 100ms after the grid says
 *   the beat did — the phase-locked loop is driven by the merged onset stream,
 *   which on most material is dominated by the hats, and a hi-hat's flux rises
 *   sooner than a snare's. Any window tight enough to be meaningful rejects it.
 *
 * Accumulating mid-band peaks per residue instead answers both at once. It needs
 * no bar alignment, because it *finds* the pair of beats the snare is on; it
 * needs no timing window, because the statistics are the timing test; and it
 * inherits `creditBeat`'s argument that what identifies a position in the bar is
 * that it is loudest *usually*.
 *
 * The residues come in pairs — whichever beat wins and the one opposite it —
 * since a backbeat is a two-beat pattern and a bar with a snare on two has one
 * on four.
 */
const BACKBEAT_MEMORY = 8;
const BACKBEAT_MARGIN = 0.04;
/** Beats of evidence before the lead means anything, on `DOWNBEAT_EVIDENCE`'s
 *  argument: four accumulators holding two credits each have a largest one by
 *  accident. */
const BACKBEAT_EVIDENCE = BEATS_PER_BAR * 3;

/**
 * Where the flux crest — peak over median — is taken to mean percussive.
 *
 * The quantity `clarity` is built from, and it is a ratio, so the mapping is
 * logarithmic. A drone's flux is nearly constant and sits near 1; a kit runs an
 * order of magnitude above its own median. Nothing here needs the boundary to be
 * sharp: what it is for is knowing which of two ways to drive the composition,
 * and the crossfade between them is what makes a wrong answer cheap.
 */
const CLARITY_FLOOR = 2.2;
const CLARITY_CEILING = 11;
/** Real seconds clarity follows the crest. Long: this is a property of the
 *  material, not of the bar, and a value that moved would be a third channel
 *  nobody asked for. */
const CLARITY_TAU = 4;

/** Frame-rate independent one-pole coefficient for a time constant. */
function coefficient(dt: number, tau: number): number {
  return 1 - Math.exp(-dt / Math.max(1e-4, tau));
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * A band's raw energy mapped into 0..1 against its *own* recent range.
 *
 * This is the load-bearing part of the whole feature, and the reasons are worth
 * keeping next to the code. Recordings differ in level by more than any binding
 * varies over its whole range, so fixed thresholds tuned on a modern master are
 * wrong on a 1960s transfer. On the microphone path the listener's distance
 * from the speaker is an arbitrary gain nothing here can know about. And bands
 * are not comparable to each other — nearly every recording has far more energy
 * below 200Hz than above 8kHz, so without this, `high` would read as "quieter
 * than the bass" rather than as "bright for this track", which is what makes
 * hats usable as a channel at all.
 */
class BandScaler {
  private ceiling = 0;
  private floor = 1;
  private envelope = 0;

  normalise(raw: number, dt: number): number {
    if (raw > this.ceiling) this.ceiling = raw;
    else this.ceiling += (raw - this.ceiling) * coefficient(dt, CEILING_FALL);
    if (raw < this.floor) this.floor = raw;
    else this.floor += (raw - this.floor) * coefficient(dt, FLOOR_RISE);

    const span = this.ceiling - this.floor;
    const target = span < MIN_SPAN ? 0 : clamp01((raw - this.floor) / span);

    const tau = target > this.envelope ? ATTACK : RELEASE;
    this.envelope += (target - this.envelope) * coefficient(dt, tau);
    return this.envelope;
  }

  reset(): void {
    this.ceiling = 0;
    this.floor = 1;
    this.envelope = 0;
  }
}

/**
 * One band's flux, its adaptive threshold, and its own onset stream.
 *
 * Three of these run side by side. Each keeps its own median, its own decaying
 * peak for strength, and its own refractory period, so a kick, a snare and a hat
 * are detected independently rather than summed into one signal in which the
 * largest of them is the only one that can ever clear a threshold.
 */
class FluxBand {
  private history: number[] = [];
  private countdown = 0;
  private ceiling = 0;
  private since = REFRACTORY;
  /** In flux units, for the meter to draw against `value`. */
  threshold = 0;
  scale = 0.01;
  /** Peak over median across the window — how transient-like this band is. */
  crest = 1;
  /** Raw flux this frame, and whether it was an event. */
  value = 0;
  fired = false;
  strength = 0;
  /** The current hit's size so far. See `AudioFrame.hitLow`. */
  hit = 0;
  private hitFrom = 0;
  private hitCeiling = 0;
  private before = 0;

  update(flux: number, amplitude: number, dt: number, silent: boolean): void {
    this.value = flux;
    this.fired = false;
    this.strength = 0;

    const capacity = Math.max(8, Math.round(FLUX_WINDOW / dt));
    this.history.push(flux);
    while (this.history.length > capacity) this.history.shift();

    /*
     * A median rather than a mean, because the peaks are what is being detected
     * and a mean is dragged upward by exactly the events it is meant to be
     * measured against — one loud snare would raise it enough to hide the next.
     */
    if (--this.countdown <= 0) {
      this.countdown = MEDIAN_EVERY;
      const sorted = [...this.history].sort((a, b) => a - b);
      const median = sorted[sorted.length >> 1] ?? 0;
      const peak = sorted[sorted.length - 1] ?? 0;
      this.threshold = Math.max(median * ONSET_SENSITIVITY, ONSET_FLOOR);
      this.crest = peak / Math.max(median, ONSET_FLOOR * 0.25);
      // Only for the meter: flux is a small number whose useful range depends
      // on the material, and a bar that never leaves the first pixel tells the
      // person tuning this nothing.
      this.scale += (Math.max(peak, ONSET_FLOOR * 2) - this.scale) * 0.25;
    }

    this.ceiling *= Math.exp(-dt / ONSET_CEILING_FALL);
    this.hitCeiling *= Math.exp(-dt / HIT_CEILING_FALL);
    this.since += dt;
    if (silent || flux <= this.threshold || this.since < REFRACTORY) {
      this.measureHit(amplitude, silent);
      this.before = amplitude;
      return;
    }

    this.since = 0;
    this.fired = true;
    this.hitFrom = this.before;
    this.measureHit(amplitude, silent);
    this.before = amplitude;
    if (flux > this.ceiling) this.ceiling = flux;
    // Against the recent peak, not the detection threshold — see
    // `ONSET_CEILING_FALL` for why the obvious denominator is the wrong one.
    this.strength = clamp01(flux / Math.max(ONSET_FLOOR * 2, this.ceiling));
  }

  /**
   * How far the band has risen since just before the hit, in *amplitude*.
   *
   * Not flux, which is a difference of decibels: a drum hit out of near silence
   * climbs sixty of them however it is played, and the ten between a soft one and
   * a hard one are lost in that. As amplitudes those ten are a factor of three.
   */
  private measureHit(amplitude: number, silent: boolean): void {
    if (silent || this.since > HIT_WINDOW) {
      this.hit = 0;
      return;
    }
    const rise = Math.max(0, amplitude - this.hitFrom);
    if (rise > this.hitCeiling) this.hitCeiling = rise;
    this.hit = this.hitCeiling > 0 ? clamp01(rise / this.hitCeiling) : 0;
  }

  /** 0..1 against the band's own display scale. */
  get shown(): number {
    return clamp01(this.value / Math.max(1e-5, this.scale));
  }

  get shownThreshold(): number {
    return clamp01(this.threshold / Math.max(1e-5, this.scale));
  }

  /**
   * How big this band is right now against its own recent peaks, 0..1 —
   * `strength` without the requirement that this frame crossed a threshold.
   *
   * `strength` is only written on frames the band fired on, which makes it the
   * wrong question for a caller asking "how much of what is happening right now is
   * *this* band". See `lockPhase`, which needs that on every onset in the merged
   * stream and not only on the ones this band claimed for itself.
   */
  get level(): number {
    return clamp01(this.value / Math.max(ONSET_FLOOR * 2, this.ceiling));
  }

  reset(): void {
    this.history = [];
    this.countdown = 0;
    this.ceiling = 0;
    this.since = REFRACTORY;
    this.threshold = 0;
    this.scale = 0.01;
    this.crest = 1;
    this.value = 0;
    this.fired = false;
    this.strength = 0;
    this.hit = 0;
    this.hitFrom = 0;
    this.hitCeiling = 0;
    this.before = 0;
  }
}

export class AudioReactor {
  private context: AudioContext | null = null;
  /** The fixed-hop tap and the silent sink that keeps it pulled. See `startTap`. */
  private tap: AudioWorkletNode | null = null;
  private tapSink: GainNode | null = null;
  /**
   * A second, independent tempo estimate, for comparison only — see `startTap`.
   *
   * `aubio_tempo` is a comb-filter tempogram over a continuous onset detection
   * function at a fixed hop: a different algorithm class from the inter-onset
   * histogram here, mature, and designed for live streams. It is here to answer one
   * question that no amount of synthetic material could — which of the two is right
   * on real music — and it is **evaluation only**. aubio is GPL-3.0 and this project
   * is MIT, so it cannot ship; the import below is dynamic and optional so that
   * removing the dependency degrades to an empty readout rather than a build error.
   */
  aubioBpm = 0;
  aubioConfidence = 0;
  /**
   * The comb-filter tempogram, and what is meant to become the tempo source — see
   * `tempogram.ts` for why the inter-onset histogram cannot be repaired.
   *
   * Fed from the same fixed hops as the comparison tracker, so the two are looking
   * at identical audio and the readout is a fair test.
   */
  private tempogram: Tempogram | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private node: MediaStreamAudioSourceNode | null = null;

  // Explicitly backed by an `ArrayBuffer` rather than the default
  // `ArrayBufferLike`: `getByteFrequencyData` will not accept a view that might
  // be over shared memory.
  private spectrum: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  /**
   * The same spectrum in unclipped decibels, read only to size a hit.
   *
   * The byte version stops at -30dB, which a kick in any modern master is over,
   * so every kick from there up came back as the same number.
   */
  private decibels = new Float32Array(0);
  /** The kick's share of the mid band, or -1 until there has been one. See
   *  `learnSpill`; the rest is the kick it is in the middle of measuring. */
  private spill = -1;
  private kickPeak: [number, number, number, number] | null = null;
  private quietBass = 0;
  private quietMiddle = 0;
  /** Each band's usual amplitude, and seconds of sound it was learned from. */
  private readonly usual = new Float64Array(FLUX_BANDS);
  private sounding = 0;
  private readonly soundChange = new SoundChange();
  private sinceSection = SECTION_GAP;
  /** Seconds a section has been waiting for a kick to land on, or -1. */
  private sectionWait = -1;
  private previous: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  /** Inclusive bin index ranges per band, resolved once the sample rate is
   *  known. Empty until `start()` has succeeded. */
  private bandBins: [number, number][] = [];
  private fluxBins: [number, number][] = [];

  private readonly scalers = Array.from({ length: BAND_COUNT }, () => new BandScaler());
  private readonly levelScaler = new BandScaler();
  private readonly bands = new Array<number>(BAND_COUNT).fill(0);

  private readonly flux = Array.from({ length: FLUX_BANDS }, () => new FluxBand());
  /** The global refractory across all three bands. A kick and its snare share a
   *  transient often enough that three streams would otherwise report one hit
   *  as three, which the tempo histogram would read as a triplet. */
  private sinceOnset = REFRACTORY;
  /** Real seconds since the low band last fired. See `LOW_STALE`. */
  private sinceLow = LOW_STALE;
  private clarity = 0;
  /** How much the published grid runs ahead of the analysed one, real seconds.
   *  See `setLatency`. */
  private latency = 0;
  /** The lock, with hysteresis. See `LOCK_RELEASE`. */
  private locked = false;
  /** Whether the tempogram is currently trusted with the period. See `COMB_TRUST`. */
  private trusted = false;
  /** Backbeat evidence: mid-band weight per residue, which of them the snare is
   *  on, and how far that pair leads the other. See `BACKBEAT_MEMORY`. */
  private readonly snareWeight = new Float32Array(BEATS_PER_BAR);
  private snarePeak = 0;
  private snareSlot = 1;
  private backbeatCredit = 0;
  private snareCredited = 0;
  private lastBackbeatBeat = -1;
  /** The fill's own follower, and the two structural timers. */
  private fill = 0;
  private fillFast = 0;
  private fillSlow = 0;
  /** The low band's amplitude this frame, held between kicks, and its usual. */
  private lowNow = 0;
  private lowLevel = 0;
  private lowUsual = 0;
  private lowGoneFor = 0;
  private lowHeldFor = 0;
  private breakLength = 0;

  private onsetTimes: number[] = [];
  /**
   * The low band's own onset times, and the stream the tempo histogram prefers.
   *
   * The merged stream is everything that crossed a threshold in any band: kicks,
   * snares, hats, guitar attacks, vocal consonants, a delay line's repeats. Their
   * intervals are a mixture of the beat, its subdivisions and whatever the
   * arrangement is doing off the grid, and the fold then credits multiples of all of
   * it — so the histogram can end up with more mass at some combination of the
   * clutter than at the beat itself. On a real 100BPM track the tracker reported
   * 136–140, which is not a multiple of 100 by anything simple.
   *
   * The kick is different, and it is the one stream that is *about* the beat. It was
   * already the cue `creditBeat` finds the downbeat with and `lockPhase` now takes
   * its phase from, both for the same reason, and the report that prompted this said
   * the low-band meter was visibly following the beat while the tempo readout was
   * not. Its intervals are whole multiples of the beat almost by definition.
   *
   * Preferred rather than required: below `MIN_ONSETS` in the window this falls back
   * to the merged stream, so material with no kick keeps exactly the tracker it had.
   */
  private lowOnsetTimes: number[] = [];
  /**
   * The onset timeline, real seconds since the capture opened — and the one
   * clock here that is read off the audio hardware rather than accumulated from
   * render frames.
   *
   * Every interval the tempo histogram measures is a difference of two values of
   * this, so a clock that runs slow reads as music that runs fast. Accumulating
   * `dt` did exactly that: the engine hands over a delta already clamped to its
   * own `MAX_DT` of a twentieth, and this clamped it again, so every frame
   * longer than 50ms threw the excess away. A run at a genuine 20fps on a loaded
   * post chain lost a few percent of every second, and a few percent of 128BPM
   * is four BPM — biased *upward*, and worst exactly when the scene is busiest.
   *
   * `AudioContext.currentTime` has none of that. It advances with the samples
   * the analyser is reading, so it cannot drift against them however the frame
   * pacing behaves, and taking it as an absolute rather than summing deltas
   * means a skipped or stretched frame moves the timeline by exactly the music
   * that went past it. See `advance`.
   */
  private elapsed = 0;
  /** `currentTime` when the capture opened, so `elapsed` starts from zero. */
  private clockOrigin = 0;
  private period = DEFAULT_PERIOD;
  private phase = 0;
  private beats = 0;
  private confidence = 0;

  /** The bar loop: its own phase, its own count, and the four accumulators that
   *  decide which beat of the four it should start on. See `creditBeat`. */
  private barPhase = 0;
  private bars = 0;
  private readonly beatWeight = new Float32Array(BEATS_PER_BAR);
  /** Peak low-band flux since the last beat — what gets credited. */
  private beatPeak = 0;
  /** Which residue of `beats` the detector currently calls beat one. */
  private downbeat = 0;
  private downbeatConfidence = 0;
  private credited = 0;
  /** Where the histogram says confidence should settle. Integrated toward on
   *  every frame by `trackTempo`, not here — see the note there. */
  private target = 0;
  /** Accumulated seconds of disagreement with the running period, and when the
   *  histogram was last consulted. See `RELOCK_HOLD`. */
  private relockPressure = 0;
  private relockAt = 0;
  /** Novelty landing near a predicted subdivision, and near a grid half a
   *  subdivision out — the null. See `PREDICT_PARTS`. */
  private predictNear = 0;
  private predictAway = 0;

  private quietFor = 0;
  private loudFor = 0;
  /** The two running levels behind `AudioFrame.loudness`, and how much
   *  non-silent material the long one has actually heard. */
  private shortLevel = 0;
  private longLevel = 0;
  private heard = 0;
  /** Decibels the analyser's byte range spans, read off the node rather than
   *  assumed — `AudioFrame.loudness` is the only figure here in absolute units
   *  and it is the only one that needs to know. */
  private dbSpan = 70;

  /**
   * The strongest tempo candidates the histogram is currently holding, and which
   * onset stream it was built from — a diagnostic, and the one this file has needed
   * all along.
   *
   * Every wrong tempo this detector has produced looked identical from outside: a
   * number that is not the tempo. Whether the histogram held a near-tie between two
   * octaves, or a single confident peak on a periodicity in the arrangement, or no
   * peak at all with the prior choosing, are three completely different faults with
   * three different fixes, and `bpm` cannot distinguish them. Two of the three were
   * diagnosed this round only by rebuilding the same measurement offline.
   *
   * Scores are relative to the winner and *after* `TEMPO_PRIOR`, because what is
   * worth seeing is the contest as the argmax saw it.
   *
   * Cost: one pass over `IOI_BINS` per onset, so a few hundred comparisons a second
   * at a busy tempo. Unlike `audioTrace` this is not gated on the panel being open,
   * because that is genuinely too little to be worth the plumbing.
   */
  readonly candidates: { bpm: number; score: number }[] = [];
  /** Which stream `estimateTempo` last used, and how many onsets it had. */
  tempoSource = "none";

  private readonly current = emptyFrame();

  private state: AudioStatus = "off";
  private activeSource: AudioSource | null = null;
  private activeDevice: string | null = null;
  private failure: string | null = null;
  /** Fired on every status change, so the panel can re-render without polling
   *  for a value that changes twice a session. */
  onStatus: (() => void) | null = null;

  get status(): AudioStatus {
    return this.state;
  }

  get source(): AudioSource | null {
    return this.activeSource;
  }

  /** The input `mic` was opened on, or null for the system default and for
   *  every display capture. */
  get device(): string | null {
    return this.activeDevice;
  }

  get error(): string | null {
    return this.failure;
  }

  /** The most recent frame. Read-only to everything but `sample`. */
  get frame(): AudioFrame {
    return this.current;
  }

  get active(): boolean {
    return this.state === "listening";
  }

  /**
   * How far ahead of the analysis the published grid should run, real seconds —
   * §3.7 of `docs/visualizer-audio-attribution.md`.
   *
   * There is latency between the speaker and this object that nothing here can
   * measure: the capture device's buffer, the browser's own, and on the display
   * path whatever the tab's output stage adds. The analysis latency is already
   * absorbed for free, because the grid *predicts* rather than reports — but a
   * prediction is only free if it is aimed where the viewer hears the beat rather
   * than where the analyser saw it, and that offset is a property of the machine.
   *
   * So it is one number, set from the config, applied to every published phase at
   * the last moment. Nothing upstream of the publication sees it: the detector,
   * the histogram and the phase-locked loop all continue to run on what actually
   * arrived, because their job is to be right about the signal rather than about
   * the room.
   *
   * Positive moves the composition earlier against the music, which is the
   * direction every source of latency in the chain pushes.
   */
  setLatency(seconds: number): void {
    this.latency = Number.isFinite(seconds) ? Math.min(0.5, Math.max(-0.2, seconds)) : 0;
  }

  private setStatus(status: AudioStatus, failure: string | null = null): void {
    this.state = status;
    this.failure = failure;
    this.onStatus?.();
  }

  /**
   * Open a capture and begin analysing.
   *
   * Only ever called from an explicit gesture. The microphone prompt is the
   * most alarming thing the browser can put in front of someone, on a page that
   * is a comic gallery — so it is never requested on load, never from a shared
   * link, and the chosen source is deliberately absent from both `VizConfig`
   * and the `vizcfg` URL codec. A pasted configuration must not be able to open
   * a stranger's microphone, and a link must not be able to send one. `device`
   * is held to the same rule for the same reason, and because an id minted for
   * this origin means nothing anywhere else.
   *
   * `device` names an input on the `mic` path — a microphone, or equally a
   * loopback device carrying what the machine is playing, which is the one way
   * of hearing a tab that does not put a capture bar over the run. Omitted, the
   * system default is opened. It is ignored on the display path, where the
   * browser's own picker chooses.
   */
  async start(source: AudioSource, device?: string): Promise<void> {
    if (this.state === "requesting") return;
    this.stop();

    const Ctor =
      window.AudioContext ??
      (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor || !navigator.mediaDevices) {
      this.setStatus("unsupported", "This browser has no Web Audio capture.");
      return;
    }

    if (source === "display" && !displayCaptureSupported()) {
      this.setStatus(
        "unsupported",
        "No tab sharing on this browser — phones don't have it. Use mic instead."
      );
      return;
    }

    this.setStatus("requesting");
    let stream: MediaStream;
    try {
      stream = source === "mic" ? await captureMic(device) : await captureDisplay();
    } catch (error) {
      const denied =
        error instanceof DOMException &&
        (error.name === "NotAllowedError" || error.name === "SecurityError");
      this.setStatus(denied ? "denied" : "error", describe(error));
      return;
    }

    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      this.setStatus(
        "silent-share",
        "That share had no audio. Tick “share tab audio” in the picker."
      );
      return;
    }

    const context = new Ctor();
    const analyser = context.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = SMOOTHING;
    // Connected to the analyser and to nothing else. Routing a microphone to
    // the destination would put the room through the speakers it is listening
    // to, which is a feedback loop rather than a monitor.
    const node = context.createMediaStreamSource(stream);
    node.connect(analyser);

    this.context = context;
    this.analyser = analyser;
    this.stream = stream;
    this.node = node;
    this.activeSource = source;
    // What was asked for rather than what arrived: `exact` below means the two
    // cannot differ, and the track's own `deviceId` is absent on the display
    // path anyway.
    this.activeDevice = source === "mic" ? (device ?? null) : null;

    const bins = analyser.frequencyBinCount;
    this.spectrum = new Uint8Array(bins);
    this.decibels = new Float32Array(analyser.frequencyBinCount);
    this.previous = new Uint8Array(bins);
    // A bin's centre frequency is `index * sampleRate / fftSize`, so the whole
    // mapping falls out of the rate the context actually opened at — which is
    // the device's, not a number worth assuming.
    const perBin = context.sampleRate / FFT_SIZE;
    this.bandBins = BAND_EDGES.map(([low, high]) => [
      Math.max(1, Math.floor(low / perBin)),
      Math.min(bins - 1, Math.ceil(high / perBin)),
    ]);
    this.fluxBins = FLUX_EDGES.map(([low, high]) => [
      Math.max(1, Math.floor(low / perBin)),
      Math.min(bins - 1, Math.ceil(high / perBin)),
    ]);
    // Whatever the node's own range is, so `trackLoudness` can turn a byte
    // difference back into decibels. The defaults are -100 and -30 and nothing
    // here changes them, but reading is free and assuming is a silent error.
    this.dbSpan = Math.max(1, analyser.maxDecibels - analyser.minDecibels);

    /*
     * Built here rather than alongside the worklet that feeds it, because it depends
     * on nothing but the sample rate and because the two failures are separate: a
     * browser with no `audioWorklet` should lose its source of hops, not its
     * estimator, and the offline bench drives `pushHop` directly with no worklet at
     * all.
     */
    this.tempogram = new Tempogram(context.sampleRate, TAP_HOP);

    // The stream ending underneath us is a real event on the display path: the
    // user stops the share from the browser's own bar, not from anything here.
    stream.getAudioTracks().forEach((track) => {
      track.addEventListener("ended", () => this.stop());
    });

    // Autoplay policy suspends a context created outside a gesture. This one is
    // inside one, but resuming is free and the failure is silent otherwise.
    if (context.state === "suspended") await context.resume().catch(() => undefined);

    // Not awaited: the analysis must start on this frame whether or not a worklet
    // and a WASM module are ready, and everything it feeds is diagnostic.
    void this.startTap(context, node);

    this.resetAnalysis();
    this.setStatus("listening");
  }

  /**
   * Start the fixed-hop tap and the comparison tracker behind it.
   *
   * Every failure here is swallowed. A browser without `audioWorklet`, a blocked
   * blob URL, an absent `aubiojs` — none of them may stop the reactor, because none
   * of what this feeds reaches the composition. The readout simply stays empty.
   */
  private async startTap(context: AudioContext, source: AudioNode): Promise<void> {
    try {
      const url = URL.createObjectURL(
        new Blob([TAP_PROCESSOR], { type: "application/javascript" })
      );
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (this.context !== context) return;

      const tap = new AudioWorkletNode(context, TAP_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { hop: TAP_HOP },
      });

      // Optional and comparison-only: aubio is GPL-3.0 against this project's MIT,
      // so a build without it must lose the second opinion and nothing else.
      let rival: { do(buffer: Float32Array): number; getBpm(): number; getConfidence(): number } | null =
        null;
      try {
        const aubio = await (await import("aubiojs")).default();
        if (this.context !== context) return;
        rival = new aubio.Tempo(TAP_BUFFER, TAP_HOP, context.sampleRate);
      } catch {
        rival = null;
      }

      tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
        this.pushHop(event.data);
        if (!rival) return;
        rival.do(event.data);
        this.aubioBpm = rival.getBpm();
        this.aubioConfidence = rival.getConfidence();
      };

      source.connect(tap);
      /*
       * Through a silenced gain to the destination, because a worklet is only
       * guaranteed to be pulled if it reaches one — a node with no route to output
       * may never have `process` called at all. At a gain of exactly zero this adds
       * no sound, so the rule the analyser path follows (never route a microphone
       * to the speakers it is listening to) is not being broken: nothing is audible
       * and there is no loop to close.
       */
      const sink = context.createGain();
      sink.gain.value = 0;
      tap.connect(sink);
      sink.connect(context.destination);

      this.tap = tap;
      this.tapSink = sink;
    } catch {
      this.tap = null;
      this.tapSink = null;
    }
  }

  /**
   * One fixed hop of mono audio, from `audioTap`.
   *
   * Public so the offline bench can drive exactly the path the worklet drives — the
   * alternative is a bench that tests something adjacent to what ships, which is how
   * four plausible changes came to be measured as improvements this round and then
   * reverted.
   */
  pushHop(hop: Float32Array): void {
    this.tempogram?.push(hop);
  }

  /** The tempogram's reading, for the panel. Zero before it has one. */
  get combBpm(): number {
    return this.tempogram?.bpm ?? 0;
  }

  get combConfidence(): number {
    return this.tempogram?.confidence ?? 0;
  }

  /** Whether the tempogram is currently supplying the period. See `COMB_TRUST`. */
  get combTrusted(): boolean {
    return this.trusted;
  }

  /** The tempogram's peak prominence in standard deviations, for the readout. */
  get combZ(): number {
    return this.tempogram?.peakZ ?? 0;
  }

  stop(): void {
    if (this.tap) this.tap.port.onmessage = null;
    this.tap?.disconnect();
    this.tapSink?.disconnect();
    this.tap = null;
    this.tapSink = null;
    this.tempogram = null;
    this.aubioBpm = 0;
    this.aubioConfidence = 0;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close().catch(() => undefined);
    this.node = null;
    this.stream = null;
    this.analyser = null;
    this.context = null;
    this.activeSource = null;
    this.activeDevice = null;
    this.resetAnalysis();
    Object.assign(this.current, emptyFrame());
    if (this.state !== "off") this.setStatus("off");
  }

  dispose(): void {
    this.onStatus = null;
    this.stop();
  }

  private resetAnalysis(): void {
    this.scalers.forEach((scaler) => scaler.reset());
    this.levelScaler.reset();
    this.flux.forEach((band) => band.reset());
    this.spill = -1;
    this.kickPeak = null;
    this.quietBass = 0;
    this.quietMiddle = 0;
    this.usual.fill(0);
    this.sounding = 0;
    this.soundChange.reset();
    this.lowNow = 0;
    this.lowLevel = 0;
    this.lowUsual = 0;
    this.sinceSection = SECTION_GAP;
    this.sectionWait = -1;
    this.current.bass = 1;
    this.current.middle = 1;
    this.current.treble = 1;
    this.sinceOnset = REFRACTORY;
    this.sinceLow = LOW_STALE;
    this.clarity = 0;
    this.locked = false;
    this.trusted = false;
    this.snareWeight.fill(0);
    this.snarePeak = 0;
    this.snareSlot = 1;
    this.backbeatCredit = 0;
    this.snareCredited = 0;
    this.lastBackbeatBeat = -1;
    this.fill = 0;
    this.fillFast = 0;
    this.fillSlow = 0;
    this.lowGoneFor = 0;
    this.lowHeldFor = 0;
    this.breakLength = 0;
    this.barPhase = 0;
    this.bars = 0;
    this.beatWeight.fill(0);
    this.beatPeak = 0;
    this.downbeat = 0;
    this.downbeatConfidence = 0;
    this.credited = 0;
    this.onsetTimes = [];
    this.lowOnsetTimes = [];
    this.elapsed = 0;
    // Read where the clock happens to be rather than assumed to be zero: a
    // context outlives nothing here, but `currentTime` counts from the
    // context's own creation and `stop()` clears the context before this runs.
    this.clockOrigin = this.context?.currentTime ?? 0;
    this.period = DEFAULT_PERIOD;
    this.phase = 0;
    this.beats = 0;
    this.confidence = 0;
    this.target = 0;
    this.predictNear = 0;
    this.predictAway = 0;
    this.relockPressure = 0;
    this.relockAt = 0;
    this.quietFor = 0;
    this.loudFor = 0;
    this.shortLevel = 0;
    this.longLevel = 0;
    this.heard = 0;
    this.current.loudness = 1;
  }

  /**
   * Advance the analysis by one frame and return the features.
   *
   * Pulled by the engine once per *drawn* frame rather than pushed on a timer
   * of its own. The engine already paces itself — `shouldDraw` skips frames to
   * hold the device's cap — and a reactor on `setInterval` would keep producing
   * features on frames the composition never sees, on a clock nothing else in
   * the run shares.
   *
   * `dt` is real seconds — the engine's unscaled frame delta, not the
   * composition clock's. It is only the fallback the filters run on if the
   * context has gone away; the analysis paces itself off the audio clock. See
   * `advance`.
   */
  sample(dt: number): AudioFrame {
    const frame = this.current;
    frame.onset = false;
    frame.onsetStrength = 0;
    frame.onsetLow = false;
    frame.onsetMid = false;
    frame.onsetHigh = false;
    frame.strengthLow = 0;
    frame.strengthMid = 0;
    frame.strengthHigh = 0;
    frame.hitLow = 0;
    frame.hitMid = 0;
    frame.hitHigh = 0;
    frame.backbeat = 0;
    frame.drop = 0;

    const analyser = this.analyser;
    if (!analyser || this.state !== "listening") return frame;

    const step = this.advance(dt);
    analyser.getByteFrequencyData(this.spectrum);
    analyser.getFloatFrequencyData(this.decibels);

    this.readBands(step);
    this.readFlux(step);
    this.trackTempo(step);
    this.readStructure(step);

    frame.low = this.bands[0];
    frame.lowMid = this.bands[1];
    frame.mid = this.bands[2];
    frame.high = this.bands[3];

    /*
     * The grid, moved forward by whatever the machine's own latency is. Applied
     * once, here, to the *published* phases only — see `setLatency`.
     *
     * The carry is what makes the counts stay consistent with the phases they
     * are published beside: a compensation that pushes the phase past a whole
     * beat has pushed the composition into the next one, and a `beatCount` left
     * behind would put every discrete gesture a beat away from the continuous
     * ones. Monotonic for any fixed latency; dragging the slider can step it,
     * which is a tuning control moving rather than a signal.
     */
    const beatLead = this.latency / this.period;
    const shiftedBeat = this.phase + beatLead;
    const beatCarry = Math.floor(shiftedBeat);
    frame.beatPhase = shiftedBeat - beatCarry;
    frame.beatCount = this.beats + beatCarry;
    frame.nextBeatIn = (1 - frame.beatPhase) * this.period;

    const barLead = this.latency / (this.period * BEATS_PER_BAR);
    const shiftedBar = this.barPhase + barLead;
    const barCarry = Math.floor(shiftedBar);
    frame.barPhase = shiftedBar - barCarry;
    frame.barCount = this.bars + barCarry;

    frame.bpm = this.confidence > 0 ? 60 / this.period : 0;
    frame.confidence = this.confidence;
    frame.downbeatConfidence = this.downbeatConfidence;
    frame.backbeatConfidence = clamp01(this.backbeatCredit);
    // Hysteresis, and the reason it is decided here rather than by each consumer
    // testing the threshold for itself. See `LOCK_RELEASE`.
    this.locked = this.locked
      ? this.confidence >= LOCK_RELEASE && !frame.silent
      : this.confidence >= LOCK_THRESHOLD && !frame.silent;
    frame.locked = this.locked;

    // The spectrum becomes the next frame's reference only after the flux has
    // been taken off it.
    this.previous.set(this.spectrum);
    return frame;
  }

  /**
   * Move `elapsed` onto the audio clock and return the step the filters and the
   * beat loop should take. See `elapsed` for why the two are not the same number
   * and `MAX_STEP` for what separates them.
   *
   * `dt` is the fallback for a context that has gone away underneath us, which
   * `sample`'s own guard makes unreachable — the analyser and the context are
   * created and cleared together — but the analysis must not stop dead on a
   * null, and a clamped render delta is what all of this used to run on.
   */
  private advance(dt: number): number {
    const context = this.context;
    if (!context) return Math.min(Math.max(dt, 1 / 240), MAX_STEP);
    const now = context.currentTime - this.clockOrigin;
    // Floored as well as capped, and the floor is reachable: `currentTime`
    // advances a render quantum at a time, so two samples inside one 128-frame
    // block read the same value — which a 240Hz display makes ordinary — and a
    // step of zero is a division by nothing in every follower downstream.
    const step = Math.min(Math.max(now - this.elapsed, 1 / 240), MAX_STEP);
    this.elapsed = now;
    return step;
  }

  private readBands(dt: number): void {
    let broadband = 0;
    for (let band = 0; band < BAND_COUNT; band++) {
      const [from, to] = this.bandBins[band];
      let sum = 0;
      for (let i = from; i <= to; i++) sum += this.spectrum[i];
      const raw = sum / Math.max(1, (to - from + 1) * 255);
      broadband += raw;
      this.bands[band] = this.scalers[band].normalise(raw, dt);
    }
    broadband /= BAND_COUNT;

    /*
     * The silence gate, and it runs on the *raw* broadband level rather than on
     * anything normalised — the whole failure it exists to catch is adaptive
     * normalisation doing its job on a signal that is only room tone.
     *
     * Held in both directions so that neither a rest in the music nor a cough
     * in the room flips it, and asymmetrically so dropping out takes longer to
     * believe than coming back.
     */
    if (broadband < SILENCE_LEVEL) {
      this.quietFor += dt;
      this.loudFor = 0;
    } else {
      this.loudFor += dt;
      this.quietFor = 0;
    }
    if (this.quietFor > SILENCE_HOLD) this.current.silent = true;
    else if (this.loudFor > SILENCE_HOLD * 0.4) this.current.silent = false;

    this.current.level = this.current.silent ? 0 : this.levelScaler.normalise(broadband, dt);
    this.trackLoudness(broadband, dt);
  }

  /**
   * Relative loudness — the one measurement here that is deliberately not
   * range-normalised, and the reason it has to exist.
   *
   * `BandScaler` maps every band into 0..1 against its own recent range. That is
   * load-bearing and it is why the detector works at all across a 1960s transfer
   * and a modern master, and across the listener's distance from the speaker.
   * It also means a quiet verse and a loud chorus both arrive as 0..1 — so the
   * single most legible thing music does is deleted in the first stage of the
   * analysis, and nothing downstream can put it back.
   *
   * A *ratio* rather than a subtraction of a running mean, which is what the
   * binding layer did instead and why it was only ever half-committed to it. A
   * subtraction is a high-pass: it is the right operation for an event channel,
   * where "louder than a moment ago" is the whole content, and the wrong one for
   * a level, because a steady groove has a steady mean and subtracting all of it
   * leaves nothing exactly where the music is most regular. A ratio holds at 1
   * through that groove and still reads 1.4 when the chorus arrives.
   *
   * Averaged and differenced in *decibels*, then converted to an amplitude
   * ratio at the end, because that is the scale the numbers arrive on:
   * `getByteFrequencyData` reports `255 * (dB - min) / (max - min)`, so a bin at
   * twice the amplitude is about twenty-two byte units higher rather than twice
   * the value. A ratio taken directly on those bytes is a ratio of decibels,
   * which is not a ratio of anything — it reads a doubling in level as about
   * 1.2 and a source with a different noise floor as a different piece of music.
   */
  private trackLoudness(broadband: number, dt: number): void {
    /*
     * The reference does not learn through a gap between tracks. A long average
     * left running through one sags toward silence, which would report the
     * pause as the quietest thing ever played and the next track's first bar as
     * a chorus — the same failure the silence gate exists to prevent one level
     * up, for the same reason.
     */
    if (this.current.silent) {
      this.current.loudness = 1;
      return;
    }
    // Both seeded at the level itself on the first frame of sound rather than
    // from wherever the filters had crept to during the silence before it. Seed
    // the long one from a short average that is only a fraction risen and the
    // reference is set below the music for the next twenty-five seconds — which
    // reads as a run that opens on a permanent chorus.
    if (this.heard <= 0) {
      this.shortLevel = broadband;
      this.longLevel = broadband;
    }
    this.shortLevel += (broadband - this.shortLevel) * coefficient(dt, LOUD_SHORT);
    this.longLevel += (broadband - this.longLevel) * coefficient(dt, LOUD_LONG);
    this.heard = Math.min(LOUD_SETTLE, this.heard + dt);

    const ratio = Math.pow(10, ((this.shortLevel - this.longLevel) * this.dbSpan) / 20);
    // Raised to the settle fraction rather than interpolated toward 1: the
    // quantity is a ratio, so its neutral is 1 and its identity fade is an
    // exponent.
    const eased = Math.pow(ratio, this.heard / LOUD_SETTLE);
    this.current.loudness = Math.min(LOUD_MAX, Math.max(LOUD_MIN, eased));
  }

  private readFlux(dt: number): void {
    const frame = this.current;
    this.sinceOnset += dt;

    /*
     * Spectral flux per band: the positive part of the change in every bin since
     * the last frame, rectified because an onset is energy *arriving* — a decay
     * is not an event, and counting it would put a second trigger on the tail of
     * every note. Divided by the band's own bin count so the three are
     * comparable; see `FLUX_EDGES`.
     */
    if (!frame.silent) this.sounding += dt;
    let bass = 0;
    for (let band = 0; band < FLUX_BANDS; band++) {
      const [from, to] = this.fluxBins[band];
      let sum = 0;
      let amplitude = 0;
      for (let i = from; i <= to; i++) {
        // -Infinity for digital silence, which comes out as the 0 it should.
        amplitude += Math.pow(10, this.decibels[i] / 20);
        const delta = this.spectrum[i] - this.maxFiltered(i, from, to);
        if (delta > 0) sum += delta;
      }
      if (!frame.silent) this.compare(band, amplitude, dt);
      if (band === 0) this.lowNow = bass = amplitude;
      if (band === 1) {
        this.learnSpill(bass, amplitude);
        amplitude = Math.max(0, amplitude - Math.max(0, this.spill) * SPILL_MARGIN * bass);
      }
      this.flux[band].update(sum / Math.max(1, (to - from + 1) * 255), amplitude, dt, frame.silent);
    }

    /*
     * The three streams, published as three — §3.3 of the attribution document.
     *
     * Outside the global refractory below on purpose. That gate exists so the
     * tempo histogram does not read a kick and the snare landing on top of it as
     * a triplet, which is a property of the histogram; a binding that wants the
     * kick and the snare separately wants both of them, on the frames they
     * actually happened.
     */
    frame.onsetLow = this.flux[0].fired;
    this.trackSection(dt);
    frame.onsetMid = this.flux[1].fired;
    frame.onsetHigh = this.flux[2].fired;
    frame.strengthLow = this.flux[0].strength;
    frame.strengthMid = this.flux[1].strength;
    frame.strengthHigh = this.flux[2].strength;
    frame.hitLow = this.flux[0].hit;
    frame.hitMid = this.flux[1].hit;
    frame.hitHigh = this.flux[2].hit;
    this.readBackbeat(frame);

    frame.fluxLow = this.flux[0].shown;
    frame.fluxMid = this.flux[1].shown;
    frame.fluxHigh = this.flux[2].shown;
    frame.fluxLowThreshold = this.flux[0].shownThreshold;
    frame.fluxMidThreshold = this.flux[1].shownThreshold;
    frame.fluxHighThreshold = this.flux[2].shownThreshold;

    // The loudest band against its own scale, so anything wanting one number
    // gets the one that is currently saying something.
    let loudest = 0;
    for (let band = 1; band < FLUX_BANDS; band++) {
      if (this.flux[band].shown > this.flux[loudest].shown) loudest = band;
    }
    frame.flux = this.flux[loudest].shown;
    frame.fluxThreshold = this.flux[loudest].shownThreshold;

    /*
     * Clarity, from the crest of whichever band is most peaked. A ratio of peak
     * to median, so it says how transient-like the material is without any
     * reference to how loud it is — a quiet kit scores high and a loud drone
     * scores low, which is the distinction the whole quantity exists to make.
     */
    let crest = 1;
    for (const band of this.flux) crest = Math.max(crest, band.crest);
    const target = frame.silent
      ? 0
      : clamp01(
          Math.log2(crest / CLARITY_FLOOR) / Math.log2(CLARITY_CEILING / CLARITY_FLOOR)
        );
    this.clarity += (target - this.clarity) * coefficient(dt, CLARITY_TAU);
    frame.clarity = this.clarity;

    /*
     * What the downbeat is found from, tracked whether or not it crossed a
     * threshold. Mostly the low band — §3.4 asks for low-band peak energy and
     * the kick is the cue — with a share of the top band mixed in, because the
     * low band alone cannot break the commonest tie in popular music: a kick on
     * one *and* three weights those two residues almost equally, and what
     * separates them is usually a cymbal on the downbeat.
     */
    const cue = this.flux[0].value + this.flux[2].value * DOWNBEAT_AIR;
    if (cue > this.beatPeak) this.beatPeak = cue;

    /*
     * The phase loop, driven by the low band's *own* onset stream — the fix for
     * §15's quarter-beat bias, and it has to live here rather than inside the
     * merged gate below.
     *
     * The merged stream cannot carry this. A kick and a hi-hat on the same eighth
     * are one merged onset, fired on whichever crossed its threshold first, and
     * that is always the hat: a hat's attack is two frames and a kick's low-band
     * flux ramps over four or five. So on the merged stream's own frame the low
     * band has not fired and often has barely moved, and the global `REFRACTORY`
     * then swallows the kick's own crossing when it arrives a frame or two later.
     * Measured: weighting the merged onset by instantaneous low-band level gave
     * *every* onset a low weight, which left the equilibrium where it was and made
     * the loop six times sloppier — the phase distribution smeared across all
     * sixteen slots instead of sitting tight on the wrong two.
     *
     * Outside the refractory is therefore the point, not an oversight. The low
     * band has a refractory of its own, so this cannot run faster than 10Hz, and
     * what it contributes is one strong correction per kick at the instant the
     * kick actually happened.
     */
    if (!frame.silent) {
      if (this.flux[0].fired) {
        this.sinceLow = 0;
        this.lowOnsetTimes.push(this.elapsed);
        while (
          this.lowOnsetTimes.length > 0 &&
          this.elapsed - this.lowOnsetTimes[0] > IOI_WINDOW
        ) {
          this.lowOnsetTimes.shift();
        }
        this.lockPhase(1);
      } else {
        this.sinceLow += dt;
      }
    }

    if (frame.silent || this.sinceOnset < REFRACTORY) return;
    let strength = 0;
    for (const band of this.flux) if (band.fired) strength = Math.max(strength, band.strength);
    if (strength <= 0) return;

    this.sinceOnset = 0;
    frame.onset = true;
    frame.onsetCount++;
    frame.onsetStrength = strength;
    this.onsetTimes.push(this.elapsed);
    while (this.onsetTimes.length > 0 && this.elapsed - this.onsetTimes[0] > IOI_WINDOW) {
      this.onsetTimes.shift();
    }
    /*
     * The merged stream's own contribution to the phase, at a fraction of the
     * gain — see `PHASE_LOW_FLOOR` for why it is small and why it is not zero.
     *
     * Full gain when the low band has gone quiet for a couple of beats, because
     * then there is no kick to defer to and this is the only phase evidence there
     * is. A jazz trio must not be left with a sixth of the loop it had.
     */
    const kickless = this.sinceLow > LOW_STALE;
    this.lockPhase(kickless ? 1 : PHASE_LOW_FLOOR);
    this.estimateTempo();
  }

  /**
   * A new section, held for a kick so that the picture's answer starts with the
   * music rather than on whichever frame the evidence happened to be enough.
   * Not held for long: a string quartet has no kick.
   */
  private trackSection(dt: number): void {
    const frame = this.current;
    frame.section = false;
    this.sinceSection += dt;
    if (frame.silent) {
      this.sectionWait = -1;
      return;
    }
    frame.change = this.soundChange.update(this.decibels, dt);
    if (this.sectionWait < 0) {
      if (frame.change < SECTION_CHANGE || this.sinceSection < SECTION_GAP) return;
      this.sectionWait = 0;
    }
    this.sectionWait += dt;
    if (!frame.onsetLow && this.sectionWait < SECTION_HOLD) return;
    frame.section = true;
    this.sectionWait = -1;
    this.sinceSection = 0;
    this.soundChange.accept();
  }

  /** One band against its usual level. See `AudioFrame.bass`. */
  private compare(band: number, amplitude: number, dt: number): void {
    const tau = Math.min(USUAL_TAU, USUAL_SETTLE + this.sounding);
    this.usual[band] += (amplitude - this.usual[band]) * coefficient(dt, tau);
    const ratio = this.usual[band] > 0 ? amplitude / this.usual[band] : 1;
    if (band === 0) this.current.bass = ratio;
    else if (band === 1) this.current.middle = ratio;
    else this.current.treble = ratio;
  }

  /**
   * Learn how much mid band a kick brings with it, so that a kick is not also
   * heard as a snare. Every kick has a click and a body that reach well past
   * 200Hz, and sized on its own the mid band called each one most of a snare.
   *
   * Only the size is corrected. Whether the band *fired* is left alone, because
   * the backbeat and the tempo are tuned on that.
   */
  private learnSpill(bass: number, middle: number): void {
    const low = this.flux[0];
    if (low.fired) {
      this.kickPeak = [this.quietBass, this.quietMiddle, bass, middle];
    } else if (this.kickPeak && low.hit > 0) {
      this.kickPeak[2] = Math.max(this.kickPeak[2], bass);
      this.kickPeak[3] = Math.max(this.kickPeak[3], middle);
    } else if (this.kickPeak) {
      const [fromBass, fromMiddle, toBass, toMiddle] = this.kickPeak;
      this.kickPeak = null;
      if (toBass > fromBass) {
        const share = Math.max(0, toMiddle - fromMiddle) / (toBass - fromBass);
        if (this.spill < 0) this.spill = share;
        this.spill += (share - this.spill) * (share < this.spill ? SPILL_FALL : SPILL_RISE);
      }
    }
    this.quietBass = bass;
    this.quietMiddle = middle;
  }

  /**
   * The backbeat: a mid-band onset landing where the bar says beats two and four
   * are — §3.3 of `docs/visualizer-audio-attribution.md`.
   *
   * Everything this needs has existed since phase 0 and there was simply no path
   * between the two facts. The bar loop knows where beat one is, `flux[1]` knows
   * when the snare hit, and the composition was being handed the maximum over all
   * three bands with the identity thrown away.
   *
   * Credited per beat rather than per hit, on `creditBeat`'s argument: any single
   * bar can have a mid-band transient anywhere, and what makes it a backbeat is
   * that it lands there *usually*. So the confidence rises over a few bars of
   * evidence and decays on beats that pass without one, and material in 3, or
   * with no snare in it, never raises it at all — which is the honest answer and
   * is what the gate downstream is for.
   *
   * One credit per beat, because a snare with a ghost note beside it is one
   * backbeat and would otherwise be two.
   */
  private readBackbeat(frame: AudioFrame): void {
    // Tracked whether or not it clears anything, exactly as the downbeat's cue
    // is: the evidence is the peak per beat, not the events that crossed a
    // threshold.
    if (this.flux[1].value > this.snarePeak) this.snarePeak = this.flux[1].value;

    if (!this.locked || this.backbeatCredit <= 0) return;
    if (!this.flux[1].fired || this.beats === this.lastBackbeatBeat) return;
    // The pair: whichever residue the snare is on and the one opposite it.
    const slot = ((this.beats % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
    const opposite = (this.snareSlot + BEATS_PER_BAR / 2) % BEATS_PER_BAR;
    if (slot !== this.snareSlot && slot !== opposite) return;

    this.lastBackbeatBeat = this.beats;
    frame.backbeat = this.flux[1].strength;
  }

  /**
   * Fold the beat that just ended into the mid-band accumulators, and re-read
   * which pair of residues the snare is on. See `BACKBEAT_MEMORY`.
   *
   * The same shape as `creditBeat` and for the same reasons, with one difference:
   * what is scored is a *pair* rather than a single residue, because a backbeat
   * is a two-beat pattern. So the two opposing sums are compared rather than the
   * four individual ones, which also makes the answer immune to the half-bar
   * ambiguity that `creditBeat` cannot resolve — a snare on two and four scores
   * the same pair whichever of the two the bar happens to think is beat one.
   */
  private creditSnare(): void {
    const slot = ((this.beats % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
    const decay = Math.exp(-1 / (BACKBEAT_MEMORY * BEATS_PER_BAR));
    for (let i = 0; i < BEATS_PER_BAR; i++) this.snareWeight[i] *= decay;
    const previous = (slot + BEATS_PER_BAR - 1) % BEATS_PER_BAR;
    this.snareWeight[previous] += this.snarePeak;
    this.snarePeak = 0;
    this.snareCredited = Math.min(BACKBEAT_EVIDENCE, this.snareCredited + 1);

    const even = this.snareWeight[0] + this.snareWeight[2];
    const odd = this.snareWeight[1] + this.snareWeight[3];
    const total = even + odd;
    if (total <= 0) return;

    const lead = Math.abs(even - odd) / total;
    this.backbeatCredit =
      clamp01((lead - BACKBEAT_MARGIN) / (0.35 - BACKBEAT_MARGIN)) *
      (this.snareCredited / BACKBEAT_EVIDENCE);
    if (this.backbeatCredit > 0) {
      // The stronger pair, and within it the stronger member — which one that is
      // does not matter to the test above and is only the label.
      const pair = even > odd ? [0, 2] : [1, 3];
      this.snareSlot = this.snareWeight[pair[0]] >= this.snareWeight[pair[1]] ? pair[0] : pair[1];
    }
  }

  /**
   * The fill, the breakdown and the drop — §3.5 of the attribution document, and
   * the three features that fire on the moments a viewer scores the whole thing
   * on.
   *
   * All three are *fast*, and that is the point of them. The section row already
   * in the binding compares a 3s average of the run's dynamics against a 22s one,
   * which is the right instrument for "the track has moved to a different level"
   * and cannot resolve a drop closer than a few seconds — by which time the
   * moment the gesture was for is over. These resolve to a frame.
   */
  private readStructure(dt: number): void {
    const frame = this.current;

    if (frame.silent) {
      this.fill = 0;
      this.lowGoneFor = 0;
      this.lowHeldFor = 0;
      this.breakLength = 0;
      frame.inBreak = false;
      return;
    }

    /*
     * The break, held in both directions on the silence gate's own argument: a
     * bar with no kick in it is not a breakdown and a single kick does not end
     * one. `breakLength` keeps running through the return so the drop below can
     * ask how long the thing it is ending actually lasted.
     */
    this.lowLevel = Math.max(this.lowNow, this.lowLevel * Math.exp(-dt / LOW_FALL));
    const bottom = this.lowUsual > 0 ? this.lowLevel / this.lowUsual : 1;
    const present = this.sounding < LOW_WARMUP || bottom > (this.lowGoneFor > 0 ? LOW_BACK : LOW_GONE);
    this.lowUsual +=
      (this.lowLevel - this.lowUsual) *
      coefficient(dt, present ? Math.min(LOW_USUAL, 0.5 + this.sounding) : LOW_USUAL_AWAY);
    if (present) {
      this.lowHeldFor += dt;
      this.lowGoneFor = 0;
    } else {
      this.lowGoneFor += dt;
      this.lowHeldFor = 0;
    }

    // In bars where there is a bar, in seconds where there is not. See
    // `BREAK_HOLD_BARS` — fixed seconds put the detector inside the gap between
    // two kicks, which is a bar-length quantity at every tempo.
    const barSeconds = this.period * BEATS_PER_BAR;
    const hold = Math.max(BREAK_HOLD, barSeconds * BREAK_HOLD_BARS);
    const minimum = Math.max(BREAK_MIN, barSeconds * BREAK_MIN_BARS);

    const wasInBreak = frame.inBreak;
    if (this.lowGoneFor > hold) {
      frame.inBreak = true;
      // The whole absence, not the part of it past the hold — otherwise the two
      // constants add and the minimum means three bars rather than the two it
      // says.
      this.breakLength = this.lowGoneFor;
    } else if (wasInBreak && this.lowHeldFor > 0) {
      frame.inBreak = false;
      // A break long enough to have been a section rather than a rest, ending on
      // the bottom coming back: the drop. Its strength is how much arrived,
      // against what is usual for the song.
      if (this.breakLength >= minimum) frame.drop = clamp01(bottom);
      this.breakLength = 0;
    } else if (!frame.inBreak) {
      this.breakLength = 0;
    }

    /*
     * The fill: onset density over the last half bar against the two bars before
     * it, weighted by how near the bar's end this moment is.
     *
     * The weighting is what makes it an anticipation rather than a busyness
     * meter. A burst of onsets at the top of a bar is a busy bar; the same burst
     * at the end of one is a run-up to the downbeat, and only the second is worth
     * the composition winding up for.
     */
    // The two averages, kept whether or not there is a lock: a lock arriving
    // mid-track should find a settled reference rather than spend three bars
    // building one.
    const bar = this.period * BEATS_PER_BAR;
    const activity = this.flux[1].value + this.flux[2].value;
    this.fillFast += (activity - this.fillFast) * coefficient(dt, bar * FILL_FAST_BARS);
    this.fillSlow += (activity - this.fillSlow) * coefficient(dt, bar * FILL_SLOW_BARS);

    if (!this.locked) {
      this.fill += (0 - this.fill) * coefficient(dt, FILL_TAU);
      frame.fill = this.fill;
      return;
    }

    // No reference is not a fill — it is a passage that has just started, and
    // reading it as one would put an anticipation on the first bar of every track.
    const ratio = this.fillSlow > 1e-4 ? this.fillFast / this.fillSlow : 0;
    const density = clamp01((ratio - FILL_RATIO) / (FILL_CEILING - FILL_RATIO));
    const where = clamp01((this.barPhase - FILL_FROM) / (FILL_TO - FILL_FROM));
    const target = density * where * where * (3 - 2 * where);
    this.fill += (target - this.fill) * coefficient(dt, FILL_TAU);
    frame.fill = this.fill;
  }

  /**
   * The previous frame's spectrum through a maximum filter over a *proportional*
   * neighbourhood — the SuperFlux trick, and most of what breaks onset detection
   * on anything with pitch in it.
   *
   * A vibrato or a glide moves energy from one bin to its neighbours, which a
   * plain difference reads as those neighbours gaining energy and therefore as
   * an onset — several times a second, on a held note, on every string and wind
   * instrument and most vocals. Comparing against the neighbourhood's maximum
   * rather than against the bin itself makes that motion invisible, while a real
   * attack, which raises the whole neighbourhood at once, survives intact.
   *
   * The width has to grow with frequency and this is the part that is easy to
   * get wrong: pitch modulation is a constant *fraction* of the frequency, so a
   * 3% vibrato moves the fundamental at 440Hz by half a bin and its twelfth
   * harmonic by nearly seven. A fixed three-bin window — which is what the
   * literature's figure means on the log-spaced filterbank it assumes, and what
   * this first did on a linear FFT — covers the fundamental and none of the
   * harmonics.
   *
   * Measured on a held tone with 3% vibrato and a half-octave glide, over 55
   * seconds: 275 false onsets at a fixed three bins, 56 at a proportional width.
   * A five-fold improvement and not a fix — that material still reaches a
   * confident tempo lock on a signal with no attack anywhere in it, and widening
   * further does not help, so the remaining source is something other than bins
   * being swept. `clarity` is what carries the honest answer there: it reads
   * 0.59 on this and 1.00 on a kit, and it is the gate the energy bindings use
   * for exactly that reason.
   *
   * Capped, because the cost is linear in the radius and the top of the range
   * would otherwise scan a hundred bins to learn nothing. Verified not to cost
   * anything on percussive material: a kit gives the same 459 onsets, the same
   * 98% lock and the same 120.7 BPM at every width tried.
   */
  private maxFiltered(index: number, from: number, to: number): number {
    const radius = Math.min(
      FLUX_MAX_RADIUS,
      Math.max(1, Math.round(index * FLUX_BANDWIDTH))
    );
    const lo = Math.max(from, index - radius);
    const hi = Math.min(to, index + radius);
    let peak = 0;
    for (let i = lo; i <= hi; i++) {
      const value = this.previous[i];
      if (value > peak) peak = value;
    }
    return peak;
  }

  /**
   * Nudge the running grid toward the onset that just arrived — a weakly
   * coupled phase-locked loop rather than a snap.
   *
   * `phase` is 0 at a beat, so its distance to the nearest whole beat is the
   * error. Positive means the beat fired before the onset did and the period is
   * running short; negative means the onset arrived first and it is running
   * long. Both are corrected a little each time, so a lock builds over several
   * beats and one spurious onset in a quiet passage bends the grid slightly
   * instead of derailing it.
   *
   * `weight` is how much this particular onset is believed to be *on the beat*
   * rather than on a subdivision, and it is what fixes the quarter-beat
   * equilibrium §15 recorded. The argument for it, and the arithmetic showing
   * where the old equilibrium came from, is on `PHASE_LOW_FLOOR`. Both gains are
   * scaled by it and not just the phase one: §15's second attempt weighted the
   * phase alone and the unweighted period term then re-imported the same
   * tie-break bias through the other side of the loop.
   */
  private lockPhase(weight: number): void {
    let error = this.phase;
    if (error > 0.5) error -= 1;
    this.phase -= error * PLL_PHASE_GAIN * weight;
    if (this.phase < 0) this.phase += 1;
    // Phase only while the comb owns the period, per `COMB_TRUST`. This term is what
    // walked the grid a fifth away from a correct estimate on real music, and there is
    // nothing for it to add once a better instrument is supplying the answer.
    if (this.trusted) return;
    this.period = clampPeriod(this.period * (1 + error * PLL_PERIOD_GAIN * weight));
  }

  /**
   * The tempo histogram: every interval between consecutive onsets in the
   * window, folded into the plausible range and smeared across its neighbours.
   *
   * Folded because a run of onsets is usually not a run of *beats* — it is beats
   * plus their subdivisions, and a quarter-second gap between two sixteenths is
   * evidence for a half-second beat rather than evidence against it. Where a
   * value has more than one reading in range, every one of them is credited:
   * octave ambiguity is real, and the histogram is a better place to resolve it
   * than the fold is. `FOLD` is the set of readings and carries the argument for
   * which ones — this comment claimed "doubling and halving" for a long time
   * while the loop under it could only double, which is why everything slower
   * than a beat used to be dropped on the floor.
   *
   * The smear is what tolerates a drummer. Two intervals 15ms apart are the
   * same tempo, and binned exactly they would be evidence for two.
   */
  private estimateTempo(): void {
    // The kick where there is one, everything otherwise. See `lowOnsetTimes`.
    const low = this.lowOnsetTimes.length >= MIN_ONSETS;
    const times = low ? this.lowOnsetTimes : this.onsetTimes;
    this.tempoSource = `${low ? "low" : "mrg"} ${times.length}`;
    if (times.length < MIN_ONSETS) {
      this.target = 0;
      return;
    }

    const histogram = new Float32Array(IOI_BINS);
    const width = (MAX_PERIOD - MIN_PERIOD) / IOI_BINS;
    let total = 0;

    for (let i = 1; i < times.length; i++) {
      const interval = times[i] - times[i - 1];
      if (interval <= 0) continue;
      // More recent evidence counts for more: a tempo change mid-window should
      // move the estimate rather than be outvoted by the tempo it replaced.
      const age = this.elapsed - times[i];
      const recency = Math.exp(-age / IOI_WINDOW);

      /*
       * The interval counts as one piece of evidence however many readings of it
       * are in range, which is why `total` is outside this loop.
       *
       * Inside it, the eighth-note gap in a 120bpm track is credited to both
       * 0.5s and 1.0s, because the range spans more than an octave and there is
       * no way to tell from one interval which is the beat. Charged per
       * candidate instead, every track with subdivisions in it would score half
       * the confidence of one without — the split is inherent to tempo, not
       * evidence of an unclear tempo, and it must not read as doubt.
       *
       * Which also means `total` is a count of intervals and not the mass this
       * loop deposits, so the ratio below is a share of the former measured
       * against the latter and saturates well before 1 — a steady pulse has read
       * 100% since the first version of this. Widening the fold does not change
       * that scale, because the readings it adds land in bins away from the peak
       * and the peak is all the ratio looks at. It is still the wrong
       * denominator, and the honest fix is a confidence that asks whether the
       * grid predicts the audio rather than whether this histogram has a point
       * on it. That wants measuring against real material, not adjusting here.
       */
      for (const [ratio, weight] of FOLD) {
        const candidate = interval * ratio;
        if (candidate < MIN_PERIOD || candidate > MAX_PERIOD) continue;
        const credit = recency * weight;
        const bin = Math.min(IOI_BINS - 1, Math.floor((candidate - MIN_PERIOD) / width));
        histogram[bin] += credit;
        if (bin > 0) histogram[bin - 1] += credit * 0.5;
        if (bin < IOI_BINS - 1) histogram[bin + 1] += credit * 0.5;
      }
      total += recency * 2;
    }

    if (total <= 0) {
      this.target = 0;
      return;
    }

    /*
     * The bin is chosen on the histogram weighted by `TEMPO_PRIOR`, and everything
     * below then reads the raw histogram at that bin — see the constant for why the
     * two are deliberately kept apart.
     */
    let best = 0;
    let peakBin = 0;
    for (let i = 0; i < IOI_BINS; i++) {
      const score = histogram[i] * TEMPO_PRIOR[i];
      if (score > best) {
        best = score;
        peakBin = i;
      }
    }
    const peak = histogram[peakBin];

    // The contest, for the readout. See `candidates`.
    this.candidates.length = 0;
    for (let i = 1; i < IOI_BINS - 1; i++) {
      const score = histogram[i] * TEMPO_PRIOR[i];
      if (score <= 0) continue;
      if (score < histogram[i - 1] * TEMPO_PRIOR[i - 1]) continue;
      if (score < histogram[i + 1] * TEMPO_PRIOR[i + 1]) continue;
      this.candidates.push({ bpm: 60 / (MIN_PERIOD + (i + 0.5) * width), score });
    }
    this.candidates.sort((a, b) => b.score - a.score);
    this.candidates.length = Math.min(3, this.candidates.length);
    for (const candidate of this.candidates) candidate.score /= Math.max(1e-9, best);

    const left = peakBin > 0 ? histogram[peakBin - 1] : 0;
    const right = peakBin < IOI_BINS - 1 ? histogram[peakBin + 1] : 0;

    // The peak taken with its shoulders, because the smear above deliberately
    // spread one tempo's evidence across three bins.
    const ratio = (peak + (left + right) * 0.5) / total;
    this.target = clamp01((ratio - PEAK_FLOOR) / (PEAK_CEILING - PEAK_FLOOR));

    /*
     * Interpolated across those shoulders rather than taken as the bin's own
     * centre: the bins are ~10ms apart, and a tempo landing between two of them
     * would otherwise be quantised to about 2 BPM — which over a minute is a
     * visible drift against the music.
     */
    const denominator = left - 2 * peak + right;
    const offset = denominator !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (left - right)) / denominator)) : 0;
    const estimate = clampPeriod(MIN_PERIOD + (peakBin + 0.5 + offset) * width);

    /*
     * A disagreement this large is not something the loop should be nudged through
     * a beat at a time — the music changed, or the lock was on a subdivision. But
     * it is not taken on sight either: see `RELOCK_HOLD`.
     */
    // Seconds since the last estimate, capped so a gap in the music does not hand
    // the next onset a whole window's worth of pressure.
    const since = this.relockAt > 0 ? Math.min(this.elapsed - this.relockAt, IOI_WINDOW) : 0;
    this.relockAt = this.elapsed;
    /*
     * The period belongs to the comb while the comb is sure of it, exactly as in
     * `lockPhase` — and this was the last writer left fighting it. With the trust
     * gate opened, `103bpm.wav` had a tempogram parked on 103.0 for the whole track
     * and a histogram hard-setting the period off it every second or so; the two
     * pulled against each other through `COMB_TAU` and the run reported a median
     * 111.6BPM with **102 relocks**, which is worse than either instrument alone.
     * The histogram is still computed — `target` is the confidence that gets the
     * lock in the first place — it simply no longer writes the answer.
     */
    if (this.trusted) {
      this.relockPressure = 0;
      return;
    }
    if (Math.abs(estimate - this.period) / this.period > RELOCK_RATIO) {
      this.relockPressure += since;
      if (this.relockPressure >= RELOCK_HOLD) {
        this.period = estimate;
        this.relockPressure = 0;
      }
    } else {
      // Decayed rather than cleared — see `RELOCK_HOLD`.
      this.relockPressure = Math.max(0, this.relockPressure - since);
    }
  }

  /**
   * Score the grid against the audio it is supposed to be predicting. See
   * `PREDICT_PARTS` for the whole argument.
   *
   * Weighted by `dt` on both sides, which is not decoration: the point of this is
   * to survive an uneven frame rate, and an accumulator counting frames rather
   * than seconds would let a burst of short frames outvote the music.
   */
  private trackPrediction(dt: number): void {
    let novelty = 0;
    for (const band of this.flux) novelty += Math.max(0, band.value - band.threshold);

    // 1 on a subdivision and 0 midway between two, and the same measure against a
    // grid offset by half a subdivision.
    const parts = this.phase * PREDICT_PARTS;
    const weight = 1 - Math.abs(parts - Math.round(parts)) * 2;
    const anti = parts + 0.5;
    const antiWeight = 1 - Math.abs(anti - Math.round(anti)) * 2;

    const fall = Math.exp(-dt / PREDICT_TAU);
    this.predictNear = this.predictNear * fall + novelty * weight * dt;
    this.predictAway = this.predictAway * fall + novelty * antiWeight * dt;
  }

  /**
   * How far the grid predicts the audio better than a grid half a subdivision
   * out, 0..1. Zero with no novelty to predict — a held pad has nothing to be
   * right or wrong about — and zero for a grid that is actively anti-aligned,
   * which the clamp folds in with merely being wrong.
   */
  private get predicted(): number {
    const total = this.predictNear + this.predictAway;
    if (total <= 1e-9) return 0;
    const lead = (this.predictNear - this.predictAway) / total;
    return clamp01((lead - PREDICT_FLOOR) / (PREDICT_CEILING - PREDICT_FLOOR));
  }

  /** Free-run the grid between onsets, and decay the lock when they stop. */
  private trackTempo(dt: number): void {
    this.phase += dt / this.period;
    while (this.phase >= 1) {
      this.phase -= 1;
      this.beats++;
      this.creditBeat();
    }
    this.trackBar(dt);
    this.trackPrediction(dt);

    /*
     * The period, from the comb filter where it is sure of itself — see `COMB_TRUST`.
     * Followed rather than taken so a re-estimate four times a second does not step
     * the grid, and clamped by `clampPeriod` like every other writer of it.
     */
    const comb = this.tempogram;
    // Hysteresis rather than a threshold: see `COMB_RELEASE`.
    this.trusted =
      comb !== null &&
      comb.bpm > 0 &&
      comb.confidence >= (this.trusted ? COMB_RELEASE : COMB_TRUST);
    if (this.trusted && comb) {
      const wanted = clampPeriod(60 / comb.bpm);
      this.period = clampPeriod(this.period + (wanted - this.period) * coefficient(dt, COMB_TAU));
    }
    // Nothing has been heard for a while: let go rather than keep a grid
    // running against music that is no longer there. Everything downstream
    // reads `confidence`, so this is the whole of the graceful fallback —
    // ambient, spoken word, a drum solo in 7 and the gap between tracks all
    // arrive here and all get the composition's own fixed grid back.
    const stale = this.elapsed - (this.onsetTimes[this.onsetTimes.length - 1] ?? -IOI_WINDOW);
    const quiet = stale > IOI_WINDOW / 2 || this.current.silent;
    if (quiet) this.target = 0;
    /*
     * Integrated here rather than where the target is computed, and the
     * difference is not cosmetic: `estimateTempo` runs on onsets, so filtering
     * there advanced the lock four times a second on a busy track and twice on
     * a sparse one. A time constant meant to be a second and a half became
     * twenty, and a perfectly steady pulse never got past half confidence — so
     * the fallback in §4.1 would have held the fixed grid forever.
     */
    /*
     * The larger of the two evidences, and nothing at all through silence — see
     * `PREDICT_PARTS` for why `max` is the right combination and why it cannot
     * deadlock. The histogram gets the lock, the prediction keeps it.
     */
    const want = quiet
      ? 0
      : Math.max(this.target, this.predicted, comb?.confidence ?? 0);
    this.confidence += (want - this.confidence) * coefficient(dt, CONFIDENCE_TAU);
  }

  /**
   * Fold the beat that just ended into the four accumulators, and re-read which
   * of them is beat one.
   *
   * The cue is that beat one carries the heaviest low-band transient, and it is
   * statistical rather than per-event: any single bar can have its loudest hit
   * anywhere, and what identifies the downbeat is that it is loudest *usually*.
   * So each beat's peak is credited to its residue and the whole set decays over
   * eight bars.
   *
   * The known limit, and it is inherent to the cue rather than to this
   * implementation: a pattern with the kick on one and three gives those two
   * residues nearly equal weight, so the answer can be half a bar out. That is a
   * far better failure than the quarter-bar-out it replaces, and resolving it
   * needs harmonic or spectral-novelty evidence this does not have.
   */
  private creditBeat(): void {
    this.creditSnare();
    const slot = ((this.beats % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
    const decay = Math.exp(-1 / (DOWNBEAT_MEMORY * BEATS_PER_BAR));
    for (let i = 0; i < BEATS_PER_BAR; i++) this.beatWeight[i] *= decay;
    // Credited to the beat that just *finished*, which is the one the peak
    // belonged to — `beats` has already been incremented past it.
    const previous = (slot + BEATS_PER_BAR - 1) % BEATS_PER_BAR;
    this.beatWeight[previous] += this.beatPeak;
    this.beatPeak = 0;
    this.credited = Math.min(DOWNBEAT_EVIDENCE, this.credited + 1);

    /*
     * The snare's evidence, spent on the ambiguity the kick's own cannot settle
     * — and this is the answer to the limitation the note above calls inherent.
     *
     * It is inherent to the *cue*, and the cue has since acquired a second half.
     * A kick on one and three weights those two residues equally, so the bar can
     * be a quarter out and `downbeatConfidence` never rises to say otherwise.
     * But `creditSnare` knows which *pair* of residues the snare is on, and a
     * downbeat is not one of them: excluding that pair collapses four candidates
     * to two, which is the half-bar ambiguity — the failure mode this file
     * already accepts as far better than the quarter-bar one.
     *
     * Measured on 128BPM material with kick on 1/3 and snare on 2/4: without
     * this the bar sat at an arbitrary quarter, and 43% of everything the fill
     * detector reported landed in the wrong part of the bar because of it.
     */
    const excluded = this.backbeatCredit > 0 ? this.snareSlot : -1;
    const opposite = excluded >= 0 ? (excluded + BEATS_PER_BAR / 2) % BEATS_PER_BAR : -1;

    let total = 0;
    let best = 0;
    let second = 0;
    let index = this.downbeat;
    for (let i = 0; i < BEATS_PER_BAR; i++) {
      const weight = this.beatWeight[i];
      // Still counted in the denominator: the confidence below is a share of all
      // the evidence, and one taken over half of it would read as certainty
      // bought by discarding the rest.
      total += weight;
      if (excluded >= 0 && (i === excluded || i === opposite)) continue;
      if (weight > best) {
        second = best;
        best = weight;
        index = i;
      } else if (weight > second) {
        second = weight;
      }
    }
    if (total <= 0) return;

    /*
     * How far the winner leads the runner-up, as a fraction of the total. The
     * margin rather than the winner's own share, because four equal
     * accumulators still have a largest one — what says the answer is real is
     * that it is *ahead*, not that it is on top.
     */
    const lead = (best - second) / total;
    this.downbeatConfidence =
      clamp01((lead - DOWNBEAT_MARGIN) / (0.25 - DOWNBEAT_MARGIN)) *
      (this.credited / DOWNBEAT_EVIDENCE);
    /*
     * Taken on the snare's evidence as well as on its own, and the difference is
     * the whole value of the exclusion above. `downbeatConfidence` measures how
     * sure the detector is of *which* beat, and on a kick-on-one-and-three
     * pattern it is correctly near zero forever. The bar's quarter alignment is a
     * separate and much better-evidenced question, and everything downstream that
     * cares — the fill's weighting, the bar shapes, the layer births — needs the
     * quarter and not the half.
     */
    if (this.downbeatConfidence > 0) {
      this.downbeat = index;
    } else if (excluded >= 0 && (this.downbeat === excluded || this.downbeat === opposite)) {
      /*
       * Moved only when it is on the wrong *quarter*, and left alone otherwise.
       *
       * The exclusion is evidence about which pair the downbeat is in, not about
       * which member of that pair it is — and on the material this exists for,
       * the two members are near-equal by construction, so an argmax between them
       * is a coin flip taken afresh every beat. Applied unconditionally it moved
       * the downbeat constantly, `trackBar` chased a target jumping half a bar at
       * a time, and the bar phase never settled anywhere: measured, the backbeat
       * landed a mean of 0.17 bars from where the bar said beats two and four
       * were, which is worse than the arbitrary-but-stable alignment it replaced.
       */
      this.downbeat = index;
    }
  }

  /**
   * The bar as a loop of its own, phase-locked to the beat grid and slid toward
   * the detected downbeat.
   *
   * A loop rather than `beatCount % 4` computed downstream, and the difference
   * is the only reason this is worth fifteen lines. The residue is a step
   * function: the frame the detector changes its mind, every bar-length gesture
   * in the composition would jump to a different part of its cycle — and the
   * bar row carries the geometry, so that is the whole picture lurching. Here
   * the same correction is a phase error fed through a slow filter, so the
   * composition slides onto the downbeat over a few bars and no frame ever
   * shows a discontinuity.
   */
  private trackBar(dt: number): void {
    const barPeriod = this.period * BEATS_PER_BAR;
    this.barPhase += dt / barPeriod;

    // Where the downbeat detector says the bar should be right now.
    const target = wrap01((this.beats + this.phase - this.downbeat) / BEATS_PER_BAR);
    let error = this.barPhase - target;
    error -= Math.round(error);
    this.barPhase -= error * coefficient(dt, BAR_LOCK_TAU);

    while (this.barPhase >= 1) {
      this.barPhase -= 1;
      this.bars++;
    }
    while (this.barPhase < 0) {
      this.barPhase += 1;
      this.bars--;
    }
  }
}

function wrap01(value: number): number {
  const wrapped = value % 1;
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

function clampPeriod(period: number): number {
  return Math.min(MAX_PERIOD, Math.max(MIN_PERIOD, period));
}

/**
 * All three processing defaults are hostile to this and all three are on by
 * default. `autoGainControl` is a compressor whose entire job is to flatten the
 * dynamics the feature exists to read — with it on, a loud chorus and a quiet
 * verse reach the analyser at the same level. `noiseSuppression` is tuned to
 * preserve speech and discard everything else, which for music means discarding
 * the music. `echoCancellation` will try to subtract the room, and the room is
 * where the speakers are.
 */
function captureMic(device?: string): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      // `exact` so an input that has gone — a cable unplugged between one run
      // and the next — fails loudly here instead of quietly falling back to the
      // built-in microphone, which on a stage means the room going through the
      // detector in front of an audience.
      ...(device ? { deviceId: { exact: device } } : {}),
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    },
  });
}

/**
 * The inputs the picker can offer.
 *
 * Names arrive only once a capture has been granted — before that the browser
 * reports a single anonymous entry, which is why the picker appears alongside
 * the first successful listen rather than on load. `default` and
 * `communications` are dropped: both are aliases for a device already in the
 * list, and the second is whatever the OS considers best for a voice call,
 * which is the wrong end of every trade-off music cares about.
 */
export async function listAudioInputs(): Promise<AudioInput[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return devices
    .filter(
      (device) =>
        device.kind === "audioinput" &&
        device.deviceId &&
        device.deviceId !== "default" &&
        device.deviceId !== "communications"
    )
    .map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `input ${index + 1}`,
    }));
}

/**
 * Whether this browser can share a tab at all.
 *
 * Mobile has no screen capture: `getDisplayMedia` is absent outright on iOS
 * Safari and on Android Chrome rather than present-and-refusing, so a call
 * there is a `TypeError` and not a `DOMException` the capture path would know
 * how to describe. The check is for the function, not for a phone — a user
 * agent string would be guessing at the same thing less reliably.
 */
export function displayCaptureSupported(): boolean {
  return typeof navigator?.mediaDevices?.getDisplayMedia === "function";
}

/**
 * Tab or system audio. Video is requested along with it because browsers
 * generally reject an audio-only display capture outright, and the track is
 * stopped the moment it arrives — nothing here wants the pixels, and leaving it
 * running would keep a capture indicator on a screen that is about to be shown
 * to an audience.
 */
async function captureDisplay(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  stream.getVideoTracks().forEach((track) => {
    track.stop();
    stream.removeTrack(track);
  });
  return stream;
}

function describe(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") return "Permission refused.";
    if (error.name === "NotFoundError") return "No input device.";
    // Only reachable with an explicit device: the input chosen for this run is
    // no longer there. See the `exact` constraint in `captureMic`.
    if (error.name === "OverconstrainedError") return "That input is gone. Pick another.";
    return error.message || error.name;
  }
  return error instanceof Error ? error.message : "Capture failed.";
}
