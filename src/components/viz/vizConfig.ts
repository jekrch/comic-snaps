import type { PostParams, StageKind } from "./engine/types";

/**
 * Which rendering path the piece runs on. "flat" is the drift stack and the
 * whole engine as it was: shards composited on one quad, everything else done
 * to the frame afterwards. The others are the spatial scenes, where the
 * composition is quads in a real projection instead.
 *
 * A kind rather than a number because there is nothing in between the two. It
 * is the one field a mode switch cannot cross-fade, and it is handled
 * explicitly everywhere the numeric fields are handled generically.
 */
export type StageMode = "flat" | StageKind;

/**
 * Order matters beyond the listing: a mode's index here is its code in an
 * encoded `vizcfg` token, so this is append-only — see `vizUrl.ts`.
 *
 * Four of these were reworked rather than added, and each one took the slot of
 * the scene it replaced: `prism` where `swarm` was, `drape` where `sheet` was,
 * `band` where `ribbons` was, `shatter` where `motes` was, and `vault`
 * untouched at its own index. So a link shared before the rework still decodes
 * to the scene that now occupies that slot — which is exactly what a reader
 * following an old `vizcfg` link should get, and the closest thing to
 * append-only available when the entries themselves were replaced in place.
 */
export const STAGE_MODES: StageMode[] = ["flat", "prism", "vault", "drape", "band", "shatter"];

export function isStageMode(value: unknown): value is StageMode {
  return typeof value === "string" && (STAGE_MODES as string[]).includes(value);
}

/**
 * Every tunable the visualizer has. The debug panel (`?vizdebug=1`) binds
 * sliders straight to this shape, so a value that isn't here can't be tuned
 * without a recompile — which is the thing most likely to eat the schedule.
 */
export interface VizConfig {
  /** Simultaneous full-bleed layers in the drift stack. */
  layerCount: number;
  /** Seconds a drift-stack layer lives, before jitter. */
  layerLifetime: number;
  layerLifetimeJitter: number;
  /** Crossfade length as a fraction of lifetime. */
  crossfade: number;
  /** Ken Burns: how far a layer zooms over its life (1 = none). */
  zoomAmount: number;
  /** Ken Burns: pan distance as a fraction of the frame. */
  panAmount: number;
  /** Max absolute rotation drift, radians. */
  rotateAmount: number;
  /** Peak opacity of a non-base layer. */
  layerOpacity: number;
  /** How strongly a layer is pushed toward its complement tint, 0..1. */
  tintAmount: number;
  /**
   * How closely the frame keeps to the colours the artist printed, 0..1.
   *
   * `keyBalance` is the guard against a white-out; this is the guard against a
   * colour-out, and it exists for the same reason: the panels are the material,
   * and a page's own palette is a large part of what there is to look at. Every
   * mechanism here that moves colour *away* from the source is scaled by it —
   * the hue excursion the director breathes, the walk the music takes the
   * colour on, whatever the cycler's sweep adds on top, and the complement the
   * layer stack tints with.
   *
   * At 0 nothing is held back and the piece is free with colour in the way it
   * always was. At 1 the frame states the page's own hue and never leaves it.
   * The default is high on purpose: a departure reads as a departure only if
   * the thing departed from is what is normally on screen, and measured over an
   * hour the old resting state was a 31° rotation with the LFO alone and 90°
   * with a track playing — which is to say there was no resting state at all.
   * See `scripts/color-fidelity.mjs`, which is the instrument that says so.
   */
  colorFidelity: number;
  /**
   * How strongly each layer is levelled toward a common key before it blends,
   * 0..1. At 0 panels composite at the brightness they were drawn at, which is
   * what lets a wall of white comic pages screen the frame to blank; at 1 a
   * bright page is brought all the way down to the target key.
   */
  keyBalance: number;
  /** Beat grid for discrete events, seconds. */
  beat: number;
  /**
   * Global rate of the composition clock, 1 = as authored. Everything else in
   * this config is expressed in clock seconds, so this is the one knob that
   * moves the whole piece — lifetimes, Ken Burns, the beat grid and the post
   * LFOs all follow it together, which is what keeps a speed change from
   * pulling the composition apart.
   */
  speed: number;
  /**
   * How strongly the effect cycler runs, 0..1. At 0 it is inert and never even
   * draws from its rng, so a preset that doesn't want it is exactly the piece
   * it was before the cycler existed. Above 0 it scales both how many effects
   * can overlap and how far each one is pushed.
   */
  psychedelia: number;
  /** Mean seconds between one cycled effect starting and the next. */
  cycleInterval: number;
  /**
   * How much the cycler favours the effects that cut the page up and put it back
   * together: the dials, the glass, the echo, the weave, the flip, the strata,
   * the aura and the mosaic. 0 leaves them at their ordinary weights.
   */
  collage: number;
  /**
   * How completely the piece periodically puts its own decoration away, 0..1.
   *
   * The counterweight to `psychedelia`, and it exists because a mode that is
   * always at its full strength has no full strength: three effects deep is a
   * texture rather than an event once it has run for five minutes, and the only
   * thing that can make a busy piece read as busy again is a stretch where it is
   * not. So every few minutes the run stands its decoration down for the better
   * part of a minute and lets the scene underneath be the picture, then brings
   * it back.
   *
   * What goes is the frame's *decoration*, never the frame: the cycler thins out
   * in proportion to this, and the reparameterisations — the folds, the maps,
   * the wrapped trail, whatever is standing and whatever the pool is running —
   * are scaled by the same factor. Everything that describes the picture itself
   * is untouched, so what is left is the scene stated plainly.
   *
   * Deliberately not a switch. At 1 the clearing is total and reads as the piece
   * stopping; the useful settings are around 0.8, where the pool drops to a
   * single shallow slot and something still arrives every twenty seconds or so —
   * a clearing the run keeps working through, rather than a gap in it.
   *
   * Inert at 0, which is the default: a preset that does not ask for this never
   * draws from the director's stream for it and replays exactly as it did.
   */
  clearing: number;
  /** Mean clock seconds between the starts of those clearings. The run itself
   *  takes about a third of the gap — see `CLEAR_SHARE`. */
  clearingInterval: number;
  /**
   * How far the composition's own parameters wander from the ones authored
   * here, 0..1. Distinct from `psychedelia`, which adds effects on top of a
   * piece holding still: this moves the piece itself — fold depth and count,
   * which way the symmetry turns, how far layers zoom, pan and rotate — so a
   * mode using it never settles at one appearance. Inert at 0.
   */
  wander: number;
  /** Rate of that drift, 1 = as authored. */
  wanderRate: number;
  /**
   * How strongly the run follows live audio, 0..1.
   *
   * Unlike `psychedelia` and `wander`, this does *not* default to 0, and the
   * reason is that it is not the gate. Nothing here can do anything until the
   * run has been given a listener, which only ever happens through an explicit
   * gesture — so a run that was never asked to listen is bit-identical to the
   * same seed before this existed whatever this value says, and a run that was
   * asked to listen almost certainly meant it. Turning it down is for taste,
   * not for consent.
   */
  reactivity: number;
  /**
   * How *suddenly* the music moves it, 0..1. The other axis from `reactivity`,
   * which is how far.
   *
   * At 1 the speeds rise within a tenth of a second of the band that drives them
   * and the hits show at full brightness. At 0 the speeds take half a second to
   * come up and longer to settle, and single hits do not show at all. Neither
   * end moves the picture: see the rule at the top of `audioBind.ts`.
   *
   * Capped, not scaled, under `prefers-reduced-motion` — see `effectiveAttack`.
   */
  attack: number;
  /**
   * How far the music may lift the press artefacts — plate misregistration, ink
   * bleed, krackle — up from zero, 0..1. Inert at 0.
   *
   * The one place audio is allowed to introduce an effect the preset did not
   * ask for, and it is deliberately the only one. Everywhere else the rule is
   * that zero means off, which protects a preset from having its geometry
   * rearranged by a kick drum — but it also leaves the fast half of the
   * response with almost nothing live to move, since on a default preset only
   * the trail terms, `chroma` and `vignette` are non-zero.
   *
   * The press is a different class from the folds. It cannot flash, it cannot
   * restructure the frame, it does not move the picture, and a comic
   * visualiser answering music with a press drifting out of register is the
   * most on-theme response available to it. So it is lifted, under a knob, and
   * nothing else is.
   */
  audioLift: number;
  /**
   * How far ahead of the analysis the composition runs, in milliseconds — §3.7
   * of `docs/visualizer-audio-attribution.md`.
   *
   * There is latency between the speaker and the analyser that nothing in the
   * engine can measure: the capture device's buffer, the browser's own, and on
   * the display path whatever the tab's output stage adds. The beat grid
   * *predicts*, so analysis latency is absorbed for free — but only if the
   * prediction is aimed where the viewer hears the beat rather than where the
   * analyser saw it, and the difference between those is a property of the
   * machine rather than of the music.
   *
   * So it is one number, and it is the one setting here that has a *correct*
   * value rather than a tasteful one: too low and every hit looks late, too high
   * and the composition anticipates visibly. Nothing above it in the chain can
   * compensate for it being wrong.
   */
  audioLatency: number;

  // --- The spatial stage ----------------------------------------------------
  // Read only when `stageKind` is not "flat". Kept at the top level rather than
  // nested so the tuning panel and the JSON clamp reach them the same way they
  // reach everything else.
  stageKind: StageMode;
  /**
   * Multiplier on how many quads a formation is built from, against the counts
   * the scene asked for.
   *
   * 1 is the scene as authored — a few panels wearing a few large crops each,
   * which is the whole design of these formations. This exists to be turned
   * *down* as readily as up: the failure mode it guards against is the frame
   * filling with small panels until the shape is texture and no single page can
   * be read. Moving it rebuilds the arrangement, so it is a tuning knob rather
   * than something to animate.
   *
   * Deliberately does not touch how many *panels* are resident. That number is
   * how many images are on screen at once, every scene has chosen it carefully,
   * and a slider that multiplied it would undo all of them at the first drag.
   * A scene with no quads at all is unaffected by this entirely, which is now
   * most of them: only `shatter` arranges instances, and only for the shards
   * that have broken off its body. Everything else on the spatial path is one
   * continuous surface, which has no instance count to be a multiple of.
   */
  stageDensity: number;
  /** Global multiplier on size: a quad's, for the one scene that has them, and
   *  the whole object's for the scenes that are a surface — a wider corridor, a
   *  larger body, a broader band. */
  stageScale: number;
  /** Added to the edge softness each scene asks for, in a quad's own uv. Up is a
   *  formation of dissolving shapes; 0 leaves every scene at its own choice. */
  stageFeather: number;
  /** Peak opacity of one slot. The washout governor for this path: the quads
   *  composite additively, so this multiplies straight into frame luminance. */
  stageOpacity: number;
  /** Where the formation sits between its two arrangements, 0..1. The swing
   *  around it is whatever headroom is left on the nearer side, so 0 and 1 are
   *  each a formation held still and 0.5 is the full fold. */
  stageMorph: number;
  /** Rate of that swing, cycles per clock second. */
  stageMorphRate: number;
  /** How strongly quads turn to face the camera. 0 leaves them lying on the
   *  formation's own surface — wallpaper — and 1 is a swarm of billboards. */
  stageBillboard: number;
  /** Rate of the per-instance opacity breath, radians per clock second. */
  stageBreathe: number;
  /** Vertical field of view, degrees. Wide is a fisheye flight; narrow
   *  flattens the formation toward the arrangement the flat path could do. */
  stageFov: number;
  /** Turn of the whole formation, radians per clock second. Signed; integrated
   *  into `VizPhases.orbit` for the same reason as every other spin here. */
  stageSpin: number;
  /** Flight through a repeating formation, units per clock second. Signed;
   *  integrated into `VizPhases.travel`. Does nothing to one that does not
   *  repeat. */
  stageFlight: number;
  /** Solids drifting in the middle distance. Capped by the texture budget as
   *  well as by this — see `Stage.setScene`. */
  stageSolids: number;
  /** How strongly a quad's roll follows the formation's own along-direction
   *  rather than a world up. Only means anything to a formation with a
   *  direction — a ribbon — and is left at 0 by everything else. */
  stageAlign: number;
  /** Vertex displacement along each quad's normal, world units. The knob that
   *  lets a surface leave its own arrangement and pass through another. */
  stageDisplace: number;
  /** Travel of that wave, world units per clock second. Signed; integrated
   *  into `VizPhases.swell`. */
  stageDisplaceRate: number;
  /** Curl-noise scatter, world units. Divergence-free, so it reads as a current
   *  through the formation rather than as per-quad jitter. */
  stageSwirl: number;

  post: PostParams;
  /** Director selection weights — see §4 of the plan. */
  weights: {
    rhyme: number;
    clash: number;
    color: number;
    random: number;
  };
}

/** Uniform-gated post defaults. Phase 1 keeps these mild: enough feedback to
 *  smear the crossfades, no halftone or posterize yet. */
export const DEFAULT_POST: PostParams = {
  feedbackAmount: 0.42,
  feedbackScale: 1.006,
  feedbackRotate: 0.0012,
  feedbackDroste: 0,
  halftone: 0,
  halftoneScale: 1.4,
  chroma: 0.15,
  posterize: 0,
  vignette: 0.35,
  exposure: 1,
  hueShift: 0,
  // Low enough that the highlights of a busy stack are inside it and get the
  // rolloff, high enough that an ordinary page's whites are untouched.
  shoulder: 0.72,
  // Every distortion is off by default; the scale/frequency values beside them
  // are the shape each one takes when something turns it on.
  droste: 0,
  drosteInner: 0.06,
  drostePeriod: 1.9,
  drosteTwist: 0,
  // Slow enough that a repeat takes the better part of a minute to arrive.
  drosteSpin: 0.04,
  tunnel: 0,
  tunnelDepth: 0.35,
  tunnelSpin: 0.05,
  pane: 0,
  // Two across, which is the chunkiest grid there is: one whole frame in the
  // middle and its own reflections closing in at the edges. Only read when the
  // pull-back is up.
  paneGrid: 2,
  paneBreathe: 0,
  // A cycle a little under a minute, so an opening and a closing are each about
  // half of one. Only read when `paneBreathe` is up.
  paneRate: 0.018,
  mobius: 0,
  // Under the 0.38 the cycler draws to, which is itself under the point where
  // the corner of the frame leaves the readable band. See the shader.
  mobiusShift: 0.28,
  // A circuit in about three and a half minutes.
  mobiusRate: 0.03,
  kaleido: 0,
  kaleidoSegments: 6,
  // The slow intrinsic turn that makes a fold legible as a fold rather than as
  // wallpaper. Only read when `kaleido` is up.
  kaleidoSpin: 0.06,
  tile: 0,
  fold: 0,
  foldScale: 1.22,
  foldOffsetX: 0.62,
  foldOffsetY: 0.34,
  foldSpin: 0.03,
  lattice: 0,
  latticeScale: 3,
  julia: 0,
  juliaZoom: 1.1,
  // Out where the walk's far side runs near the cardioid's edge, which is where
  // the sets are filigree rather than a disc with a large flat middle. Only read
  // when `julia` is up, as are the six below.
  juliaShape: 0.86,
  juliaSpin: 0.02,
  juliaTrap: 0.5,
  juliaSpread: 0.8,
  juliaFlight: 0,
  juliaAnchor: 0.3,
  juliaBind: 0.5,
  juliaDepth: 0.5,
  juliaEdge: 0,
  // Both off, so nothing that merely passes through the fractal — the cycler's
  // own julia pulse above all — has its picture changed. The one preset that
  // flies into the set is the one that needs them.
  juliaFacet: 0,
  juliaPlate: 0,
  juliaPlateFold: 0,
  juliaChunk: 0,
  juliaChunkGrid: 0.5,
  juliaDrift: 0,
  deck: 0,
  // Eight panels: enough that the deal reads as a page rather than as a frame
  // cut in four, and few enough that every one of them is still a large crop.
  deckDepth: 3,
  deckSpread: 0.08,
  // About seven degrees.
  deckTurn: 0.12,
  deckSeed: 0,
  warp: 0,
  warpScale: 2.4,
  warpSpeed: 0.35,
  ripple: 0,
  rippleFreq: 16,
  pond: 0,
  // Tighter rings than the centred ripple's default, and necessarily so: the
  // spacing that reads as rings is a fraction of the *pool*, not of the frame,
  // and a default pool is half the frame's height across. About two and a half
  // rings in one. The amplitude is derived from this — see POND_SLOPE — so
  // moving it changes the grain and not the violence.
  pondFreq: 34,
  pondSources: 3,
  // A pool about the height of the frame across, which is the scale the whole
  // effect is for: large enough to read as an event in the picture, small
  // enough that there is picture left around it.
  pondReach: 0.45,
  // Half way between a standing pool and rain on it — the reading that shows
  // both halves of what the parameter does to anyone who finds the slider.
  pondBurst: 0.5,
  pondSwirl: 0,
  // A ring crosses a default reach in about eight seconds.
  pondRate: 0.25,
  pondSeed: 0,
  twist: 0,
  bulge: 0,
  quasi: 0,
  quasiFreq: 14,
  turbulence: 0,
  turbulenceScale: 2.2,
  turbulenceSpeed: 0.12,
  melt: 0,
  // About ninety pixels to a feature at the default render scale — six percent
  // of the frame's height, which is the page's masses rather than its drawing
  // and the grain the melt reads best at. See the field note on `melt` for why
  // the level is free to move without the picture coming apart.
  meltLevel: 6.5,
  // Straight down the frame. The obvious one, and the only one that reads as
  // the picture giving way under itself rather than as a current in it.
  meltAngle: 1.5708,
  flow: 0,
  flowScale: 2.6,
  // High retention. The field is what carries the effect's slowness, and at low
  // decay it restates itself every second and reads as a boil instead.
  flowDecay: 0.97,
  react: 0,
  // Mitosis: the window where Gray-Scott makes dividing blobs rather than
  // either dying out or flooding. The interesting values are all within a few
  // thousandths of these.
  reactFeed: 0.037,
  reactKill: 0.062,
  reactScale: 1.6,
  slit: 0,
  slitAxis: 0,
  slitLuma: 0,
  slitDepth: 0.6,
  wake: 0,
  // A quarter of the ring — about a fifth of a second at the capture stride,
  // which is a fringe on anything moving at the speed a panel drifts and a
  // visible second colour on anything the cycler is swinging.
  wakeSpread: 0.25,
  wakeLead: 0,
  disperse: 0,
  keyplate: 0,
  // Sixteen pixels to a feature at the default render scale: linework, balloon
  // edges and the finest hatching stay in the held half, and everything the eye
  // reads as a *shape* goes with the map.
  keyplateLevel: 4,
  relief: 0,
  // Thirty-two pixels to a feature at the default render scale: the modelling
  // inside a panel rather than its linework, which is the scale at which a page
  // reads as terrain instead of as crumpled foil.
  reliefLevel: 5,
  // A circuit in about two minutes.
  reliefRate: 0.05,
  blur: 0,
  blurSpin: 0,
  bloom: 0,
  bloomThreshold: 0.68,
  bloomRadius: 0.02,
  caustics: 0,
  causticsScale: 3.4,
  causticsSpeed: 0.05,
  misreg: 0,
  misregSpread: 0.006,
  moire: 0,
  moireSpread: 0.09,
  benday: 0,
  krackle: 0,
  krackleScale: 26,
  krackleThreshold: 0.62,
  bleed: 0,
  bleedRadius: 1.6,
  paper: 0,
  neon: 0,
  neonHue: 0.55,
  neonSpread: 0.5,
  neonWidth: 1.6,
  sheen: 0,
  sheenBands: 3.5,
  sheenDrift: 0.02,
  contour: 0,
  contourBands: 7,
  solarize: 0,
  dials: 0,
  dialsCount: 5,
  dialsSwing: 1.1,
  dialsRate: 0.1,
  glass: 0,
  glassScale: 3,
  glassSpread: 0.09,
  glassTint: 0.5,
  glassRate: 0.14,
  echo: 0,
  echoDepth: 0.3,
  echoHues: 0.8,
  echoRate: 0.04,
  weave: 0,
  weaveCount: 8,
  weaveSlide: 0.12,
  weaveTint: 0.4,
  weaveRate: 0.25,
  flip: 0,
  flipCount: 5,
  flipTint: 0.7,
  flipRate: 0.12,
  aura: 0,
  auraBands: 9,
  auraReach: 0.05,
  auraRate: 0.2,
  mosaic: 0,
  mosaicCount: 5,
  mosaicTint: 0.5,
  mosaicRate: 0.05,
  strata: 0,
  strataDepth: 0.05,
  strataHues: 0.8,
  strataTint: 0.5,
  strataRate: 0.25,
};

export const DEFAULT_CONFIG: VizConfig = {
  // Two. A base layer and one thing over it reads as a composition; three or
  // more reads as a pile, and the slider still goes to eight for anyone who
  // wants one.
  layerCount: 2,
  layerLifetime: 26,
  layerLifetimeJitter: 0.35,
  crossfade: 0.42,
  zoomAmount: 1.28,
  panAmount: 0.14,
  rotateAmount: 0.05,
  layerOpacity: 0.85,
  tintAmount: 0.22,
  colorFidelity: 0.7,
  keyBalance: 0.75,
  beat: 2,
  speed: 1,
  psychedelia: 0,
  cycleInterval: 14,
  collage: 0,
  clearing: 0,
  // Three minutes between clearings, which nothing runs at until a preset turns
  // the depth up. Chosen against the cycler's chapters rather than by eye: a
  // movement lasts three to seven minutes, so a clearing at this spacing lands
  // once or twice inside each one and reads as a pause in what the piece is
  // saying rather than as the end of it.
  clearingInterval: 180,
  wander: 0,
  wanderRate: 1,
  reactivity: 0.75,
  // The middle of the three characters — "groove". A little under full, because
  // the beat row is the half of the response that can read as a flinch and the
  // half that is worth having is the geometry breathing on the bar; leaving a
  // third of the fast row's drive on the bar's shape costs no depth and takes
  // the sharpest edge off the default.
  attack: 0.7,
  // Non-zero for the same reason `reactivity` is: nothing here can happen until
  // the run has been given a listener, which only ever comes from a gesture, so
  // this is a taste default rather than a consent gate. Modest — the press
  // should read as breathing with the music, not as an effect that arrived.
  audioLift: 0.4,
  // Milliseconds. A middling figure for a display capture on a desktop browser:
  // the analysis window is 43ms on its own, and the capture and output stages
  // either side of it are the same order again. It is a starting point to be
  // adjusted by ear, not a measurement — see `audioLatency`.
  audioLatency: 80,
  stageKind: "flat",
  stageDensity: 1,
  stageScale: 1,
  stageFeather: 0,
  stageOpacity: 0.55,
  stageMorph: 0.5,
  // A little under five minutes for the round trip. The formation is the largest
  // thing on screen, so it is held to the slowest rate in the engine — this is
  // the piece becoming something else, not an animation. Halved along with the
  // spins when the formations became a few large pages: at these sizes there is
  // something to read in every frame, and the rates that suited a crowd of small
  // crops hurried all of it past.
  stageMorphRate: 0.0035,
  stageBillboard: 0.75,
  stageBreathe: 0.08,
  stageFov: 55,
  stageSpin: 0.022,
  stageFlight: 0.8,
  stageSolids: 2,
  stageAlign: 0,
  stageDisplace: 0,
  stageDisplaceRate: 0.12,
  stageSwirl: 0,
  post: { ...DEFAULT_POST },
  // Heavily toward the wildcard. Every preset inherits this, so what a run shows
  // next is mostly unrelated to what it is showing now — the gallery read wide
  // rather than as a chain of near-neighbours.
  //
  // The other three are held low but deliberately *not* zero. They are the axes
  // a viewer tunes along, and a weight of 0 is a slider that has to be moved off
  // its end before it does anything; at 0.1 each the affinities are still
  // present in the mix and raising one is a change of degree.
  weights: { rhyme: 0.1, clash: 0.1, color: 0.1, random: 0.7 },
};

/**
 * The ladder the speed control steps through. Discrete rather than a slider on
 * purpose: it is offered on the launch modal and on auto-hiding chrome that a
 * finger has to hit, where a tap target beats a drag.
 */
export const VIZ_SPEEDS = [0.5, 0.75, 1, 1.5, 2] as const;
export const VIZ_MIN_SPEED = VIZ_SPEEDS[0];
export const VIZ_MAX_SPEED = VIZ_SPEEDS[VIZ_SPEEDS.length - 1];

/** Nearest rung to an arbitrary value, for a config that came from JSON. */
export function nearestSpeed(value: number): number {
  return VIZ_SPEEDS.reduce((best, rung) =>
    Math.abs(rung - value) < Math.abs(best - value) ? rung : best
  );
}

export function formatSpeed(value: number): string {
  return `${Number(value.toFixed(2))}×`;
}

export function cloneConfig(config: VizConfig): VizConfig {
  return { ...config, post: { ...config.post }, weights: { ...config.weights } };
}

// --- Tunable fields ---------------------------------------------------------

export type ConfigGroup =
  | "stack"
  | "motion"
  | "post"
  | "shape"
  | "field"
  | "optics"
  | "print"
  | "cycle"
  | "audio"
  | "stage"
  | "director";

export interface ConfigField {
  group: ConfigGroup;
  /** Dotted path, matching the shape emitted by the tuning panel's JSON. */
  path: string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** One line of plain English for the tuning panel's tooltip. May be empty. */
  hint: string;
  get: (config: VizConfig) => number;
  set: (config: VizConfig, value: number) => void;
}

/**
 * What each slider does, in the terms someone watching the frame would use
 * rather than the terms the shader does. Keyed by path and looked up by
 * `field()` so the table below stays one line per tunable — a hint missing
 * here is simply a slider with no tooltip, not a broken one.
 */
const HINTS: Record<string, string> = {
  layerCount: "How many full-bleed panels are composited at once.",
  layerLifetime: "Seconds a panel stays on screen before it is retired.",
  layerLifetimeJitter: "Spread in those lifetimes, so layers don't all turn over together.",
  crossfade: "How much of a panel's life is spent fading in and out.",
  layerOpacity: "Peak strength of the panels stacked over the base one.",
  beat: "The grid discrete events snap to, in seconds.",
  keyBalance: "How hard bright pages are levelled toward a common tone. The guard against a white-out.",

  speed: "Rate of the whole composition clock — moves every other timing with it.",
  zoomAmount: "How far a panel zooms over its life.",
  panAmount: "How far a panel drifts across the frame.",
  rotateAmount: "How far a panel is allowed to tilt as it drifts.",
  tintAmount: "How strongly each layer is pushed toward its complementary colour.",
  colorFidelity: "How closely the frame keeps to the colours the artist printed. The guard against a colour-out.",

  "post.feedbackAmount": "How much of the last frame is kept, smearing motion into trails.",
  "post.feedbackScale": "Zoom on the kept frame each pass — over 1 pushes the trails outward.",
  "post.feedbackRotate": "Turn on the kept frame each pass, so the trails spiral.",
  "post.feedbackDroste": "Bends the feedback into a corridor receding into itself.",
  "post.halftone": "Dot screen over the frame, the way printed ink lays down.",
  "post.halftoneScale": "Size of those dots.",
  "post.chroma": "Colour fringing toward the edges, as if the lens split the light.",
  "post.posterize": "Crushes the tones into flat bands of colour.",
  "post.vignette": "Darkens the corners.",
  "post.exposure": "Overall brightness.",
  "post.shoulder":
    "Where highlights start rolling off instead of clipping. Lower keeps overlapping brights coloured rather than white.",
  "post.hueShift": "Rotates every colour around the wheel.",
  "post.neon": "The drawing's own linework lights up.",
  "post.neonHue": "The colour it lights up in.",
  "post.neonSpread": "How far the colour turns as a line changes direction.",
  "post.neonWidth": "Whether it finds the linework or the big shapes.",
  "post.sheen": "An oil-slick sheen laid over the tones, leaving every value alone.",
  "post.sheenBands": "How many colours the slick runs through.",
  "post.sheenDrift": "How fast they crawl.",
  "post.contour": "Draws contour lines through the tones, like a map.",
  "post.contourBands": "How many lines.",
  "post.solarize": "Inverts the brightest tones — a burnt, photographic reversal.",

  "post.pane": "Backs the view up until the frame is repeated in mirrored panes.",
  "post.paneGrid": "How many copies of the frame span the screen when it is fully backed up.",
  "post.paneBreathe": "Opens the panes out and closes them again, over and over.",
  "post.paneRate": "How fast that opening and closing cycles.",
  "post.mobius": "Slides the picture sideways inside itself, with the edges pinned.",
  "post.mobiusShift": "How far it slides.",
  "post.mobiusRate": "How fast the direction of the slide turns.",
  "post.kaleido": "Mirrors the frame into a kaleidoscope.",
  "post.kaleidoSegments": "How many mirrored wedges.",
  "post.kaleidoSpin": "How fast the kaleidoscope turns.",
  "post.tile": "Repeats the frame as a mirrored grid.",
  "post.tunnel": "Bends the frame into a tube receding away from you.",
  "post.tunnelDepth": "How far back the tube goes.",
  "post.tunnelSpin": "How fast the tube rotates.",
  "post.fold": "Folds the frame back over itself, again and again.",
  "post.foldScale": "Zoom applied at each fold.",
  "post.foldOffsetX": "Where the fold is centred, left to right.",
  "post.foldOffsetY": "Where the fold is centred, top to bottom.",
  "post.foldSpin": "How fast the fold turns.",
  "post.lattice": "Wraps the frame into a repeating grid of cells.",
  "post.latticeScale": "How many cells across.",
  "post.julia": "Draws the page along a Julia set — detail at every scale, forever.",
  "post.juliaZoom": "How much of the fractal fits in the frame. Low magnifies its centre.",
  "post.juliaShape": "Which set. Low is round and solid, high is open filigree.",
  "post.juliaSpin": "How fast one set becomes the next. The mode's whole motion.",
  "post.juliaTrap": "Where the page is picked up along each orbit — a point, or a ring.",
  "post.juliaSpread": "How much of the page is run through the fractal's filaments.",
  "post.juliaFlight": "Flight into the fractal, forever. Negative flies back out.",
  "post.juliaAnchor": "Holds the page near its own size. The guard against soft, over-blown patches.",
  "post.juliaBind": "How much the panel's own shapes bend the fractal's edges.",
  "post.juliaDepth": "Bands the page by escape time — the layers that sweep past as you fly in.",
  "post.juliaEdge": "Squares off the filaments. Low is arcs and fluid, high is straight lines and corners.",
  "post.juliaFacet": "Carries the page in flat facets, so whole pieces of panel stay readable.",
  "post.juliaPlate": "Cuts windows in the figure showing the panel plain, so you can see what it was.",
  "post.juliaPlateFold": "Sets the windows turning, mirrored into a few big wedges instead of holding still.",
  "post.juliaChunk": "Builds the figure out of whole panels, halving at every contour as you fly in.",
  "post.juliaChunkGrid": "How many panels go round the figure. Low is a few large ones — every band inward doubles it.",
  "post.juliaDrift": "Wanders the point the flight is heading into, so new focuses emerge.",
  "post.droste": "Recursion: the frame inside itself, without end.",
  "post.drosteInner": "Size of the hole the recursion falls into.",
  "post.drostePeriod": "How much zoom fits between one repeat and the next.",
  "post.drosteTwist": "Winds the recursion into a spiral.",
  "post.drosteSpin": "How fast the recursion drifts inward.",
  "post.deck": "Cuts the frame into panels and deals them out — each one stays perfectly sharp.",
  "post.deckDepth": "How many panels the page is cut into.",
  "post.deckSpread": "How far they slide.",
  "post.deckTurn": "How far they turn.",
  "post.deckSeed": "Redraws the layout.",
  "post.dials": "Cuts the frame into rings that turn against each other and realign.",
  "post.dialsCount": "How many rings.",
  "post.dialsSwing": "How far they turn before coming back.",
  "post.dialsRate": "How fast they go round.",
  "post.glass": "Leaded panes, each holding a piece of the picture at its own size.",
  "post.glassScale": "How many panes fit down the frame.",
  "post.glassSpread": "How far a pane slides out of register.",
  "post.glassTint": "How strongly the panes are stained.",
  "post.glassRate": "How fast they slide.",
  "post.echo": "Coloured copies of the ink receding behind the picture.",
  "post.echoDepth": "How far back the last copy is.",
  "post.echoHues": "How much of the spectrum the copies run through.",
  "post.echoRate": "How fast the colours travel outward.",
  "post.weave": "Weaves the page out of paper ribbons that slide over and under each other.",
  "post.weaveCount": "How many ribbons fit down the frame.",
  "post.weaveSlide": "How far a ribbon slides out of place.",
  "post.weaveTint": "How strongly the ribbons are dyed.",
  "post.weaveRate": "How fast the wave passes through them.",
  "post.flip": "Tiles of the page turning over in waves, dyed on the back.",
  "post.flipCount": "How many tiles fit down the frame.",
  "post.flipTint": "How strongly the backs are dyed.",
  "post.flipRate": "How fast the waves come.",
  "post.aura": "Poster colours radiating from the shapes in the drawing.",
  "post.auraBands": "How many bands of colour.",
  "post.auraReach": "How far from the ink they spread.",
  "post.auraRate": "How fast the bands travel.",
  "post.mosaic": "The page made of copies of itself, falling endlessly into the middle one.",
  "post.mosaicCount": "How many copies across.",
  "post.mosaicTint": "How strongly the copies are coloured by the page they add up to.",
  "post.mosaicRate": "How fast the fall is.",
  "post.strata": "Cuts the page into stacked sheets of paper, ink in front.",
  "post.strataDepth": "How far apart the sheets are.",
  "post.strataHues": "How much of the spectrum the sheets run through.",
  "post.strataTint": "How strongly the sheets are coloured.",
  "post.strataRate": "How fast the viewpoint circles.",
  "post.warp": "Pushes the frame around with smooth noise.",
  "post.warpScale": "Size of the warp — low is broad swells, high is fine churn.",
  "post.warpSpeed": "How fast the warp moves.",
  "post.ripple": "Rings rippling out from the centre.",
  "post.rippleFreq": "How tightly packed those rings are.",
  "post.pond": "The same rings, but from several places at once instead of the centre.",
  "post.pondFreq": "How tightly packed those rings are.",
  "post.pondSources": "How many places they come from.",
  "post.pondReach": "How far each one carries. Low is a few small pools; high floods the frame.",
  "post.pondBurst": "Standing pools at 0, drops landing and spreading at 1.",
  "post.pondSwirl": "Turns the push sideways, so the rings drag the picture round instead of in and out.",
  "post.pondRate": "How fast the rings travel.",
  "post.pondSeed": "Redraws the arrangement: new places, spacings and headings.",
  "post.twist": "Rotates the frame more the further out you go.",
  "post.bulge": "Pushes the centre toward you, or away, like a lens.",
  "post.quasi": "Lays a quasicrystal interference pattern over the frame.",
  "post.quasiFreq": "How fine that pattern is.",
  "post.turbulence": "Churns the frame with layered noise.",
  "post.turbulenceScale": "Size of the churn.",
  "post.turbulenceSpeed": "How fast it churns.",

  "post.melt": "The picture runs under its own weight — light and dark flow opposite ways.",
  "post.meltLevel": "How coarsely the flow reads the page. Low shreds; high stretches.",
  "post.meltAngle": "Which way it runs.",
  "post.flow": "Drags the frame along a current that remembers where it has been.",
  "post.flowScale": "Size of the eddies in that current.",
  "post.flowDecay": "How long the current holds its history. High is slow and smooth.",
  "post.react": "A dividing, cell-like growth displaces the frame.",
  "post.reactFeed": "How fast that growth spreads.",
  "post.reactKill": "How fast it dies back. Works against feed to set the pattern.",
  "post.reactScale": "Size of the cells.",
  "post.slit": "Each slice of the frame is taken from a different moment.",
  "post.slitAxis": "Whether the scan runs down the frame or across it.",
  "post.slitLuma": "Take the delay from brightness rather than from position.",
  "post.slitDepth": "How far back in time the oldest slice comes from.",

  "post.wake": "The colour plates lag behind the movement, so motion leaves colour.",
  "post.wakeSpread": "How far behind the lagging plates read.",
  "post.wakeLead": "Which colour trails furthest — red or blue.",
  "post.disperse": "Splits the frame into its colours, like a prism.",
  "post.keyplate": "Holds the drawing near its own place while the colour goes where the distortion sends it.",
  "post.keyplateLevel": "Where the drawing ends and the colour begins.",
  "post.relief": "Lights the page as if its tones were hills, with the light slowly moving.",
  "post.reliefLevel": "How coarse the terrain is.",
  "post.reliefRate": "How fast the light goes round.",
  "post.blur": "Blur streaking out from the centre.",
  "post.blurSpin": "Bends that streak into a spin around the centre.",
  "post.bloom": "Glow bleeding out of the brightest areas.",
  "post.bloomThreshold": "How bright an area has to be before it glows.",
  "post.bloomRadius": "How far the glow spreads.",

  "post.caustics": "A net of moving light, as if the page were under water.",
  "post.causticsScale": "Size of the mesh.",
  "post.causticsSpeed": "How fast the light moves across it.",
  "post.misreg": "Colour plates printed off-register.",
  "post.misregSpread": "How far the plates drift apart.",
  "post.moire": "Interference between overlaid print screens.",
  "post.moireSpread": "How far those screens are turned from each other.",
  "post.benday": "Ben-Day dots that shift and breathe rather than sit still.",
  "post.krackle": "Kirby crackle — blots of black energy over the frame.",
  "post.krackleScale": "Size of the crackle cells.",
  "post.krackleThreshold": "How much of the frame the crackle covers.",
  "post.bleed": "Ink spreading into the paper, softening the darks.",
  "post.bleedRadius": "How far the ink spreads.",
  "post.paper": "Newsprint texture and warmth over everything.",

  psychedelia: "How eagerly the piece turns effects on and off by itself.",
  cycleInterval: "Average seconds between one of those effects and the next.",
  collage: "How often those effects are ones that cut up or recolour the drawing.",
  clearing: "How far the effects stand down during the quiet stretches between them.",
  clearingInterval: "Average seconds between one of those quiet stretches and the next.",
  wander: "How far the composition drifts from the settings on this panel.",
  wanderRate: "How fast that drift moves.",

  stageDensity: "How many pages a formation is built from. Down for fewer, larger crops.",
  stageScale: "Size of the formation, or of its pages where it has them.",
  stageFeather: "Softness of each page's edge.",
  stageOpacity: "Strength of each page. The main guard against a washed-out frame.",
  stageMorph: "Where the formation sits between its two shapes.",
  stageMorphRate: "How fast it swings between them.",
  stageBillboard: "How strongly pages turn to face you instead of lying on the surface.",
  stageBreathe: "Rate of the slow fade in and out of each page.",
  stageFov: "Camera field of view. Wide is a fisheye, narrow flattens the formation.",
  stageSpin: "How fast the whole formation turns.",
  stageFlight: "How fast the camera flies through it.",
  stageSolids: "Loose panels drifting in the middle distance.",
  stageAlign: "How strongly pages follow the direction of a curving formation.",
  stageDisplace: "Pushes the surface out along its own normal, in waves.",
  stageDisplaceRate: "How fast that wave travels.",
  stageSwirl: "A current running through the formation, scattering it.",

  reactivity: "How far the composition follows the music, once it is listening.",
  attack: "How quickly motion speeds up with the music, and how brightly hits show.",
  audioLift: "How far the music may push the press out of register on its own.",
  audioLatency: "Milliseconds the composition runs ahead, to cancel capture delay. Raise until hits land on the beat.",

  "weights.rhyme": "Favour a next panel that echoes the one on screen.",
  "weights.clash": "Favour one that cuts against it.",
  "weights.color": "Favour one close to it in colour.",
  "weights.random": "Favour a wildcard, unrelated to what is showing.",
};

/** Section blurbs for the tuning panel, on the same principle as `HINTS`. */
export const GROUP_HINTS: Record<ConfigGroup, string> = {
  stack: "The stack of full-bleed panels the flat path composites.",
  motion: "How panels drift, zoom and turn — and how fast the clock runs.",
  post: "Treatments over the finished frame: trails, tone and colour.",
  shape: "Distortions that re-map where the frame is drawn — folds, tunnels, mirrors.",
  field: "Displacements read out of something with a history of its own — a simulation, the run's past, or the page itself.",
  optics: "Lens behaviour: dispersion, radial blur and bloom.",
  print: "Comic-press artefacts — plates, screens, ink and paper.",
  cycle: "How much the piece changes itself while it runs.",
  audio: "How far the run follows music it can hear. Start listening from the readout above.",
  stage: "The 3D formations. Ignored while the mode is a flat one.",
  director: "What the engine looks for when it picks the next panel.",
};

const field = (
  group: ConfigGroup,
  path: string,
  label: string,
  min: number,
  max: number,
  step: number,
  get: ConfigField["get"],
  set: ConfigField["set"]
): ConfigField => ({ group, path, label, min, max, step, hint: HINTS[path] ?? "", get, set });

/**
 * One source of truth for every tunable and its legal range. The tuning panel
 * renders sliders from this, and pasted JSON is clamped against it — so a
 * hand-written config cannot reach a value the sliders could not, which is what
 * keeps the §7 limits meaningful for custom configs too.
 */
export const CONFIG_FIELDS: ConfigField[] = [
  field("stack", "layerCount", "layers", 1, 8, 1, (c) => c.layerCount, (c, v) => (c.layerCount = v)),
  field("stack", "layerLifetime", "lifetime", 4, 90, 1, (c) => c.layerLifetime, (c, v) => (c.layerLifetime = v)),
  field("stack", "layerLifetimeJitter", "jitter", 0, 0.8, 0.01, (c) => c.layerLifetimeJitter, (c, v) => (c.layerLifetimeJitter = v)),
  field("stack", "crossfade", "crossfade", 0.05, 1, 0.01, (c) => c.crossfade, (c, v) => (c.crossfade = v)),
  field("stack", "layerOpacity", "opacity", 0.1, 1, 0.01, (c) => c.layerOpacity, (c, v) => (c.layerOpacity = v)),
  field("stack", "beat", "beat", 0.25, 8, 0.25, (c) => c.beat, (c, v) => (c.beat = v)),
  field("stack", "keyBalance", "key balance", 0, 1, 0.01, (c) => c.keyBalance, (c, v) => (c.keyBalance = v)),

  field("motion", "speed", "speed", VIZ_MIN_SPEED, VIZ_MAX_SPEED, 0.05, (c) => c.speed, (c, v) => (c.speed = v)),
  field("motion", "zoomAmount", "zoom", 1, 2.5, 0.01, (c) => c.zoomAmount, (c, v) => (c.zoomAmount = v)),
  field("motion", "panAmount", "pan", 0, 0.45, 0.005, (c) => c.panAmount, (c, v) => (c.panAmount = v)),
  field("motion", "rotateAmount", "rotate", 0, 0.35, 0.005, (c) => c.rotateAmount, (c, v) => (c.rotateAmount = v)),
  field("motion", "tintAmount", "tint", 0, 1, 0.01, (c) => c.tintAmount, (c, v) => (c.tintAmount = v)),
  field("motion", "colorFidelity", "true colour", 0, 1, 0.01, (c) => c.colorFidelity, (c, v) => (c.colorFidelity = v)),

  field("post", "post.feedbackAmount", "feedback", 0, 0.98, 0.01, (c) => c.post.feedbackAmount, (c, v) => (c.post.feedbackAmount = v)),
  field("post", "post.feedbackScale", "fb scale", 0.97, 1.05, 0.001, (c) => c.post.feedbackScale, (c, v) => (c.post.feedbackScale = v)),
  field("post", "post.feedbackRotate", "fb spin", -0.02, 0.02, 0.0005, (c) => c.post.feedbackRotate, (c, v) => (c.post.feedbackRotate = v)),
  field("post", "post.feedbackDroste", "fb corridor", 0, 1, 0.01, (c) => c.post.feedbackDroste, (c, v) => (c.post.feedbackDroste = v)),
  field("post", "post.halftone", "halftone", 0, 1, 0.01, (c) => c.post.halftone, (c, v) => (c.post.halftone = v)),
  field("post", "post.halftoneScale", "ht scale", 0.3, 4, 0.05, (c) => c.post.halftoneScale, (c, v) => (c.post.halftoneScale = v)),
  field("post", "post.chroma", "chroma", 0, 1.5, 0.01, (c) => c.post.chroma, (c, v) => (c.post.chroma = v)),
  field("post", "post.posterize", "posterize", 0, 1, 0.01, (c) => c.post.posterize, (c, v) => (c.post.posterize = v)),
  field("post", "post.vignette", "vignette", 0, 1, 0.01, (c) => c.post.vignette, (c, v) => (c.post.vignette = v)),
  field("post", "post.exposure", "exposure", 0.2, 1.8, 0.01, (c) => c.post.exposure, (c, v) => (c.post.exposure = v)),
  field("post", "post.shoulder", "shoulder", 0.4, 1, 0.01, (c) => c.post.shoulder, (c, v) => (c.post.shoulder = v)),
  field("post", "post.hueShift", "hue", -1, 1, 0.01, (c) => c.post.hueShift, (c, v) => (c.post.hueShift = v)),
  field("post", "post.neon", "neon ink", 0, 1, 0.01, (c) => c.post.neon, (c, v) => (c.post.neon = v)),
  field("post", "post.neonHue", "neon hue", 0, 1, 0.01, (c) => c.post.neonHue, (c, v) => (c.post.neonHue = v)),
  field("post", "post.neonSpread", "neon spread", 0, 1, 0.01, (c) => c.post.neonSpread, (c, v) => (c.post.neonSpread = v)),
  field("post", "post.neonWidth", "neon width", 0.5, 6, 0.1, (c) => c.post.neonWidth, (c, v) => (c.post.neonWidth = v)),
  field("post", "post.sheen", "sheen", 0, 1, 0.01, (c) => c.post.sheen, (c, v) => (c.post.sheen = v)),
  field("post", "post.sheenBands", "sheen bands", 1, 8, 0.1, (c) => c.post.sheenBands, (c, v) => (c.post.sheenBands = v)),
  field("post", "post.sheenDrift", "sheen drift", 0, 0.08, 0.002, (c) => c.post.sheenDrift, (c, v) => (c.post.sheenDrift = v)),
  field("print", "post.contour", "contours", 0, 1, 0.01, (c) => c.post.contour, (c, v) => (c.post.contour = v)),
  field("print", "post.contourBands", "contour lines", 2, 24, 0.5, (c) => c.post.contourBands, (c, v) => (c.post.contourBands = v)),
  field("post", "post.solarize", "solarize", 0, 1, 0.01, (c) => c.post.solarize, (c, v) => (c.post.solarize = v)),

  field("shape", "post.pane", "panes", 0, 1, 0.01, (c) => c.post.pane, (c, v) => (c.post.pane = v)),
  // Whole numbers only. The map is happy with a fraction — mirror-tiling is
  // defined at every scale — but a partial cell at the frame's edge is a copy
  // the eye reads as a mistake rather than as a smaller grid.
  field("shape", "post.paneGrid", "pane grid", 2, 4, 1, (c) => c.post.paneGrid, (c, v) => (c.post.paneGrid = v)),
  field("shape", "post.paneBreathe", "pane breath", 0, 1, 0.01, (c) => c.post.paneBreathe, (c, v) => (c.post.paneBreathe = v)),
  // Capped at a cycle every seventeen seconds. This is a zoom of a whole octave
  // across the entire frame, so it is governed like the reparameterisations
  // rather than like a knob: past this it stops being the view backing up and
  // becomes the frame being pumped, which is the §7 limit's territory.
  field("shape", "post.paneRate", "pane rate", 0, 0.06, 0.002, (c) => c.post.paneRate, (c, v) => (c.post.paneRate = v)),
  field("shape", "post.mobius", "mobius", 0, 1, 0.01, (c) => c.post.mobius, (c, v) => (c.post.mobius = v)),
  field("shape", "post.mobiusShift", "mobius slide", 0, 0.6, 0.01, (c) => c.post.mobiusShift, (c, v) => (c.post.mobiusShift = v)),
  field("shape", "post.mobiusRate", "mobius turn", 0, 0.12, 0.002, (c) => c.post.mobiusRate, (c, v) => (c.post.mobiusRate = v)),
  field("shape", "post.deck", "deal", 0, 1, 0.01, (c) => c.post.deck, (c, v) => (c.post.deck = v)),
  field("shape", "post.deckDepth", "panels", 1, 4, 1, (c) => c.post.deckDepth, (c, v) => (c.post.deckDepth = v)),
  field("shape", "post.deckSpread", "deal spread", 0, 0.25, 0.005, (c) => c.post.deckSpread, (c, v) => (c.post.deckSpread = v)),
  field("shape", "post.deckTurn", "deal turn", 0, 0.4, 0.01, (c) => c.post.deckTurn, (c, v) => (c.post.deckTurn = v)),
  field("shape", "post.deckSeed", "deal layout", 0, 1, 0.01, (c) => c.post.deckSeed, (c, v) => (c.post.deckSeed = v)),
  field("shape", "post.dials", "dials", 0, 1, 0.01, (c) => c.post.dials, (c, v) => (c.post.dials = v)),
  field("shape", "post.dialsCount", "dial count", 2, 12, 1, (c) => c.post.dialsCount, (c, v) => (c.post.dialsCount = v)),
  field("shape", "post.dialsSwing", "dial swing", 0, 3.1, 0.05, (c) => c.post.dialsSwing, (c, v) => (c.post.dialsSwing = v)),
  field("shape", "post.dialsRate", "dial rate", 0, 0.4, 0.005, (c) => c.post.dialsRate, (c, v) => (c.post.dialsRate = v)),
  field("shape", "post.glass", "stained glass", 0, 1, 0.01, (c) => c.post.glass, (c, v) => (c.post.glass = v)),
  field("shape", "post.glassScale", "pane count", 1.5, 8, 0.1, (c) => c.post.glassScale, (c, v) => (c.post.glassScale = v)),
  field("shape", "post.glassSpread", "pane slip", 0, 0.3, 0.005, (c) => c.post.glassSpread, (c, v) => (c.post.glassSpread = v)),
  field("shape", "post.glassTint", "pane colour", 0, 1, 0.01, (c) => c.post.glassTint, (c, v) => (c.post.glassTint = v)),
  field("shape", "post.glassRate", "pane rate", 0, 0.5, 0.005, (c) => c.post.glassRate, (c, v) => (c.post.glassRate = v)),
  field("print", "post.echo", "ink echo", 0, 1, 0.01, (c) => c.post.echo, (c, v) => (c.post.echo = v)),
  field("print", "post.echoDepth", "echo depth", 0, 0.8, 0.01, (c) => c.post.echoDepth, (c, v) => (c.post.echoDepth = v)),
  field("print", "post.echoHues", "echo colours", 0, 2, 0.05, (c) => c.post.echoHues, (c, v) => (c.post.echoHues = v)),
  field("print", "post.echoRate", "echo flow", 0, 0.2, 0.005, (c) => c.post.echoRate, (c, v) => (c.post.echoRate = v)),
  field("shape", "post.weave", "weave", 0, 1, 0.01, (c) => c.post.weave, (c, v) => (c.post.weave = v)),
  field("shape", "post.weaveCount", "ribbon count", 3, 20, 1, (c) => c.post.weaveCount, (c, v) => (c.post.weaveCount = v)),
  field("shape", "post.weaveSlide", "ribbon slide", 0, 0.4, 0.005, (c) => c.post.weaveSlide, (c, v) => (c.post.weaveSlide = v)),
  field("shape", "post.weaveTint", "ribbon dye", 0, 1, 0.01, (c) => c.post.weaveTint, (c, v) => (c.post.weaveTint = v)),
  field("shape", "post.weaveRate", "ribbon rate", 0, 1, 0.01, (c) => c.post.weaveRate, (c, v) => (c.post.weaveRate = v)),
  field("shape", "post.flip", "tile flip", 0, 1, 0.01, (c) => c.post.flip, (c, v) => (c.post.flip = v)),
  field("shape", "post.flipCount", "flip tiles", 2, 12, 1, (c) => c.post.flipCount, (c, v) => (c.post.flipCount = v)),
  field("shape", "post.flipTint", "flip dye", 0, 1, 0.01, (c) => c.post.flipTint, (c, v) => (c.post.flipTint = v)),
  field("shape", "post.flipRate", "flip rate", 0, 0.5, 0.005, (c) => c.post.flipRate, (c, v) => (c.post.flipRate = v)),
  field("print", "post.aura", "aura", 0, 1, 0.01, (c) => c.post.aura, (c, v) => (c.post.aura = v)),
  field("print", "post.auraBands", "aura bands", 2, 20, 0.5, (c) => c.post.auraBands, (c, v) => (c.post.auraBands = v)),
  field("print", "post.auraReach", "aura reach", 0.01, 0.15, 0.005, (c) => c.post.auraReach, (c, v) => (c.post.auraReach = v)),
  field("print", "post.auraRate", "aura flow", 0, 1, 0.01, (c) => c.post.auraRate, (c, v) => (c.post.auraRate = v)),
  field("shape", "post.mosaic", "mosaic", 0, 1, 0.01, (c) => c.post.mosaic, (c, v) => (c.post.mosaic = v)),
  field("shape", "post.mosaicCount", "mosaic tiles", 3, 9, 2, (c) => c.post.mosaicCount, (c, v) => (c.post.mosaicCount = v)),
  field("shape", "post.mosaicTint", "mosaic dye", 0, 1, 0.01, (c) => c.post.mosaicTint, (c, v) => (c.post.mosaicTint = v)),
  field("shape", "post.mosaicRate", "mosaic fall", 0, 0.2, 0.005, (c) => c.post.mosaicRate, (c, v) => (c.post.mosaicRate = v)),
  field("shape", "post.strata", "cut paper", 0, 1, 0.01, (c) => c.post.strata, (c, v) => (c.post.strata = v)),
  field("shape", "post.strataDepth", "paper depth", 0, 0.15, 0.005, (c) => c.post.strataDepth, (c, v) => (c.post.strataDepth = v)),
  field("shape", "post.strataHues", "paper colours", 0, 2, 0.05, (c) => c.post.strataHues, (c, v) => (c.post.strataHues = v)),
  field("shape", "post.strataTint", "paper dye", 0, 1, 0.01, (c) => c.post.strataTint, (c, v) => (c.post.strataTint = v)),
  field("shape", "post.strataRate", "paper sway", 0, 1, 0.01, (c) => c.post.strataRate, (c, v) => (c.post.strataRate = v)),
  field("shape", "post.kaleido", "kaleido", 0, 1, 0.01, (c) => c.post.kaleido, (c, v) => (c.post.kaleido = v)),
  field("shape", "post.kaleidoSegments", "segments", 2, 16, 1, (c) => c.post.kaleidoSegments, (c, v) => (c.post.kaleidoSegments = v)),
  field("shape", "post.kaleidoSpin", "kaleido spin", -0.4, 0.4, 0.005, (c) => c.post.kaleidoSpin, (c, v) => (c.post.kaleidoSpin = v)),
  field("shape", "post.tile", "tile", 0, 1, 0.01, (c) => c.post.tile, (c, v) => (c.post.tile = v)),
  field("shape", "post.fold", "fold", 0, 1, 0.01, (c) => c.post.fold, (c, v) => (c.post.fold = v)),
  field("shape", "post.foldScale", "fold zoom", 1, 1.6, 0.01, (c) => c.post.foldScale, (c, v) => (c.post.foldScale = v)),
  field("shape", "post.foldOffsetX", "fold x", -1.5, 1.5, 0.01, (c) => c.post.foldOffsetX, (c, v) => (c.post.foldOffsetX = v)),
  field("shape", "post.foldOffsetY", "fold y", -1.5, 1.5, 0.01, (c) => c.post.foldOffsetY, (c, v) => (c.post.foldOffsetY = v)),
  field("shape", "post.foldSpin", "fold spin", -0.2, 0.2, 0.005, (c) => c.post.foldSpin, (c, v) => (c.post.foldSpin = v)),
  field("shape", "post.lattice", "lattice", 0, 1, 0.01, (c) => c.post.lattice, (c, v) => (c.post.lattice = v)),
  field("shape", "post.latticeScale", "lattice cells", 1, 8, 0.1, (c) => c.post.latticeScale, (c, v) => (c.post.latticeScale = v)),
  field("shape", "post.julia", "julia set", 0, 1, 0.01, (c) => c.post.julia, (c, v) => (c.post.julia = v)),
  // Reaches far deeper than a knob on a static figure would need, because this
  // is also the flight's altitude: the wrap that lets the flight run forever is
  // a statement about a *neighbourhood* of the fixed point, so a preset that
  // flies sets this low and one that wants the whole set in frame sets it high.
  field("shape", "post.juliaZoom", "julia zoom", 0.04, 3, 0.01, (c) => c.post.juliaZoom, (c, v) => (c.post.juliaZoom = v)),
  field("shape", "post.juliaShape", "julia shape", 0, 1, 0.01, (c) => c.post.juliaShape, (c, v) => (c.post.juliaShape = v)),
  // Narrow, and the narrowest rate in the file. The seed walking is not a motion
  // *of* the picture but a replacement of it, so what looks like a slow number
  // here is already the fastest a set can turn into the next one and still be
  // read as the same figure changing (§6).
  field("shape", "post.juliaSpin", "julia walk", -0.12, 0.12, 0.002, (c) => c.post.juliaSpin, (c, v) => (c.post.juliaSpin = v)),
  field("shape", "post.juliaTrap", "trap radius", 0, 1.4, 0.01, (c) => c.post.juliaTrap, (c, v) => (c.post.juliaTrap = v)),
  field("shape", "post.juliaSpread", "trap spread", 0.15, 2, 0.01, (c) => c.post.juliaSpread, (c, v) => (c.post.juliaSpread = v)),
  // Capped at a fifth of an e-fold a second — a doubling every three and a half
  // seconds, which is a dive rather than a flight. The rate that reads as
  // travelling into something rather than falling into it is a quarter of that.
  field("shape", "post.juliaFlight", "julia flight", -0.2, 0.2, 0.005, (c) => c.post.juliaFlight, (c, v) => (c.post.juliaFlight = v)),
  field("shape", "post.juliaAnchor", "page anchor", 0, 1, 0.01, (c) => c.post.juliaAnchor, (c, v) => (c.post.juliaAnchor = v)),
  field("shape", "post.juliaBind", "page bind", 0, 1, 0.01, (c) => c.post.juliaBind, (c, v) => (c.post.juliaBind = v)),
  field("shape", "post.juliaDepth", "depth bands", 0, 1, 0.01, (c) => c.post.juliaDepth, (c, v) => (c.post.juliaDepth = v)),
  field("shape", "post.juliaEdge", "trap edge", 0, 1, 0.01, (c) => c.post.juliaEdge, (c, v) => (c.post.juliaEdge = v)),
  field("shape", "post.juliaFacet", "page facets", 0, 1, 0.01, (c) => c.post.juliaFacet, (c, v) => (c.post.juliaFacet = v)),
  // Capped at half. Past that the windows outnumber the figure and the mode is
  // a comic with a fractal in it rather than the other way round.
  field("shape", "post.juliaPlate", "page plates", 0, 0.5, 0.01, (c) => c.post.juliaPlate, (c, v) => (c.post.juliaPlate = v)),
  // Five steps: off, then three wedges through six. Stepped because what it sets
  // is a count of mirrors, and a fraction of a mirror does not close.
  field("shape", "post.juliaPlateFold", "plate fold", 0, 1, 0.25, (c) => c.post.juliaPlateFold, (c, v) => (c.post.juliaPlateFold = v)),
  field("shape", "post.juliaChunk", "page chunks", 0, 1, 0.01, (c) => c.post.juliaChunk, (c, v) => (c.post.juliaChunk = v)),
  // Seven steps, and stepped rather than continuous because what it sets is a
  // count of copies round a winding: only whole numbers close, and a fraction of
  // one is a seam that walks round the figure.
  field("shape", "post.juliaChunkGrid", "chunk count", 0, 1, 1 / 6, (c) => c.post.juliaChunkGrid, (c, v) => (c.post.juliaChunkGrid = v)),
  // Capped at three quarters of a half-frame. Past that the vanishing point
  // spends most of its circuit off the edge of the picture, and the series that
  // hides the flight's wrap is being asked about a part of the plane it was
  // never a series about.
  field("shape", "post.juliaDrift", "flight drift", 0, 0.75, 0.01, (c) => c.post.juliaDrift, (c, v) => (c.post.juliaDrift = v)),
  field("shape", "post.droste", "droste", 0, 1, 0.01, (c) => c.post.droste, (c, v) => (c.post.droste = v)),
  field("shape", "post.drosteInner", "droste inner", 0.02, 0.25, 0.005, (c) => c.post.drosteInner, (c, v) => (c.post.drosteInner = v)),
  field("shape", "post.drostePeriod", "droste period", 0.4, 3, 0.05, (c) => c.post.drostePeriod, (c, v) => (c.post.drostePeriod = v)),
  field("shape", "post.drosteTwist", "droste twist", -3, 3, 1, (c) => c.post.drosteTwist, (c, v) => (c.post.drosteTwist = v)),
  field("shape", "post.drosteSpin", "droste rate", -0.25, 0.25, 0.005, (c) => c.post.drosteSpin, (c, v) => (c.post.drosteSpin = v)),
  field("shape", "post.tunnel", "tunnel", 0, 1, 0.01, (c) => c.post.tunnel, (c, v) => (c.post.tunnel = v)),
  // Capped well below where the arithmetic breaks: depth over the radius floor
  // is how many rings deep the tube goes, and past about eight they alias into
  // a shimmer no ramp can make calm.
  field("shape", "post.tunnelDepth", "tunnel depth", 0.05, 0.5, 0.01, (c) => c.post.tunnelDepth, (c, v) => (c.post.tunnelDepth = v)),
  field("shape", "post.tunnelSpin", "tunnel rate", -0.3, 0.3, 0.005, (c) => c.post.tunnelSpin, (c, v) => (c.post.tunnelSpin = v)),
  field("shape", "post.warp", "warp", 0, 1, 0.01, (c) => c.post.warp, (c, v) => (c.post.warp = v)),
  field("shape", "post.warpScale", "warp scale", 0.5, 8, 0.1, (c) => c.post.warpScale, (c, v) => (c.post.warpScale = v)),
  field("shape", "post.warpSpeed", "warp rate", 0, 2, 0.01, (c) => c.post.warpSpeed, (c, v) => (c.post.warpSpeed = v)),
  field("shape", "post.ripple", "ripple", 0, 1, 0.01, (c) => c.post.ripple, (c, v) => (c.post.ripple = v)),
  field("shape", "post.rippleFreq", "ripple freq", 2, 60, 1, (c) => c.post.rippleFreq, (c, v) => (c.post.rippleFreq = v)),
  field("shape", "post.pond", "pond", 0, 1, 0.01, (c) => c.post.pond, (c, v) => (c.post.pond = v)),
  // Wider than the ripple's range at both ends. The low end is one slow heave
  // per pool and the high end is a pool of fine corrugations — and unlike the
  // ripple, neither end can tear the page, because the amplitude falls as the
  // spacing tightens.
  field("shape", "post.pondFreq", "pond freq", 4, 90, 1, (c) => c.post.pondFreq, (c, v) => (c.post.pondFreq = v)),
  // Whole sources. The shader takes it as a loop bound, so the fractional part
  // of a slider position would simply be discarded.
  field("shape", "post.pondSources", "pond drops", 1, 4, 1, (c) => c.post.pondSources, (c, v) => (c.post.pondSources = v)),
  // The frame's half-height is 0.5 and its corner is near 0.9, so the top of
  // this is one source covering the whole picture — which is the centred ripple
  // again, and worth having as the far end of the range rather than as a mode.
  field("shape", "post.pondReach", "pond reach", 0.08, 0.9, 0.01, (c) => c.post.pondReach, (c, v) => (c.post.pondReach = v)),
  field("shape", "post.pondBurst", "pond drops/pools", 0, 1, 0.01, (c) => c.post.pondBurst, (c, v) => (c.post.pondBurst = v)),
  field("shape", "post.pondSwirl", "pond swirl", 0, 1, 0.01, (c) => c.post.pondSwirl, (c, v) => (c.post.pondSwirl = v)),
  field("shape", "post.pondRate", "pond rate", 0, 0.8, 0.01, (c) => c.post.pondRate, (c, v) => (c.post.pondRate = v)),
  field("shape", "post.pondSeed", "pond layout", 0, 1, 0.01, (c) => c.post.pondSeed, (c, v) => (c.post.pondSeed = v)),
  field("shape", "post.twist", "twist", -1, 1, 0.01, (c) => c.post.twist, (c, v) => (c.post.twist = v)),
  field("shape", "post.bulge", "bulge", -1, 1, 0.01, (c) => c.post.bulge, (c, v) => (c.post.bulge = v)),
  field("shape", "post.quasi", "quasicrystal", 0, 1, 0.01, (c) => c.post.quasi, (c, v) => (c.post.quasi = v)),
  field("shape", "post.quasiFreq", "quasi freq", 3, 40, 0.5, (c) => c.post.quasiFreq, (c, v) => (c.post.quasiFreq = v)),
  field("shape", "post.turbulence", "turbulence", 0, 1, 0.01, (c) => c.post.turbulence, (c, v) => (c.post.turbulence = v)),
  field("shape", "post.turbulenceScale", "turb scale", 0.5, 6, 0.1, (c) => c.post.turbulenceScale, (c, v) => (c.post.turbulenceScale = v)),
  field("shape", "post.turbulenceSpeed", "turb rate", 0, 0.6, 0.005, (c) => c.post.turbulenceSpeed, (c, v) => (c.post.turbulenceSpeed = v)),

  // The buffer-backed displacements. Both are simulations rather than formulas,
  // so what is tunable here is the field's own character; how fast it moves is
  // not on offer, because a field carries its own history and there is no rate
  // in it to raise.
  field("field", "post.melt", "melt", 0, 1, 0.01, (c) => c.post.melt, (c, v) => (c.post.melt = v)),
  field("field", "post.meltLevel", "melt grain", 3, 9, 0.1, (c) => c.post.meltLevel, (c, v) => (c.post.meltLevel = v)),
  field("field", "post.meltAngle", "melt heading", 0, 6.283, 0.01, (c) => c.post.meltAngle, (c, v) => (c.post.meltAngle = v)),
  field("field", "post.flow", "flow", 0, 1, 0.01, (c) => c.post.flow, (c, v) => (c.post.flow = v)),
  field("field", "post.flowScale", "flow scale", 0.5, 8, 0.1, (c) => c.post.flowScale, (c, v) => (c.post.flowScale = v)),
  field("field", "post.flowDecay", "flow hold", 0.8, 0.995, 0.005, (c) => c.post.flowDecay, (c, v) => (c.post.flowDecay = v)),
  field("field", "post.react", "reaction", 0, 1, 0.01, (c) => c.post.react, (c, v) => (c.post.react = v)),
  // Narrow on purpose. Outside roughly these bounds Gray-Scott either dies back
  // to a flat field or floods it, and both are a displacement map that does not
  // move — so the sliders only reach the range where there is a pattern at all.
  field("field", "post.reactFeed", "feed", 0.02, 0.06, 0.001, (c) => c.post.reactFeed, (c, v) => (c.post.reactFeed = v)),
  field("field", "post.reactKill", "kill", 0.05, 0.07, 0.0005, (c) => c.post.reactKill, (c, v) => (c.post.reactKill = v)),
  // Floored at 1: the stencil is in texels and cannot be narrower than one, so
  // the shader clamps it there anyway and a slider reaching below would be a
  // stretch of travel that did nothing.
  field("field", "post.reactScale", "cell size", 1, 3, 0.05, (c) => c.post.reactScale, (c, v) => (c.post.reactScale = v)),
  field("field", "post.wake", "colour wake", 0, 1, 0.01, (c) => c.post.wake, (c, v) => (c.post.wake = v)),
  field("field", "post.wakeSpread", "wake depth", 0.02, 1, 0.01, (c) => c.post.wakeSpread, (c, v) => (c.post.wakeSpread = v)),
  field("field", "post.wakeLead", "wake lead", 0, 1, 0.01, (c) => c.post.wakeLead, (c, v) => (c.post.wakeLead = v)),
  field("field", "post.slit", "slit-scan", 0, 1, 0.01, (c) => c.post.slit, (c, v) => (c.post.slit = v)),
  field("field", "post.slitAxis", "slit axis", 0, 1, 0.01, (c) => c.post.slitAxis, (c, v) => (c.post.slitAxis = v)),
  field("field", "post.slitLuma", "slit by tone", 0, 1, 0.01, (c) => c.post.slitLuma, (c, v) => (c.post.slitLuma = v)),
  field("field", "post.slitDepth", "slit depth", 0.05, 1, 0.01, (c) => c.post.slitDepth, (c, v) => (c.post.slitDepth = v)),

  field("optics", "post.caustics", "caustics", 0, 1, 0.01, (c) => c.post.caustics, (c, v) => (c.post.caustics = v)),
  field("optics", "post.causticsScale", "caustic mesh", 1, 12, 0.1, (c) => c.post.causticsScale, (c, v) => (c.post.causticsScale = v)),
  field("optics", "post.causticsSpeed", "caustic drift", 0, 0.2, 0.005, (c) => c.post.causticsSpeed, (c, v) => (c.post.causticsSpeed = v)),
  field("optics", "post.disperse", "dispersion", 0, 0.6, 0.005, (c) => c.post.disperse, (c, v) => (c.post.disperse = v)),
  field("optics", "post.keyplate", "key hold", 0, 0.9, 0.01, (c) => c.post.keyplate, (c, v) => (c.post.keyplate = v)),
  field("optics", "post.keyplateLevel", "key split", 2, 6, 0.1, (c) => c.post.keyplateLevel, (c, v) => (c.post.keyplateLevel = v)),
  field("optics", "post.relief", "relief", 0, 1, 0.01, (c) => c.post.relief, (c, v) => (c.post.relief = v)),
  field("optics", "post.reliefLevel", "relief grain", 2, 8, 0.1, (c) => c.post.reliefLevel, (c, v) => (c.post.reliefLevel = v)),
  field("optics", "post.reliefRate", "relief light", 0, 0.2, 0.005, (c) => c.post.reliefRate, (c, v) => (c.post.reliefRate = v)),
  field("optics", "post.blur", "radial blur", 0, 1, 0.01, (c) => c.post.blur, (c, v) => (c.post.blur = v)),
  field("optics", "post.blurSpin", "blur spin", 0, 1, 0.01, (c) => c.post.blurSpin, (c, v) => (c.post.blurSpin = v)),
  // Capped well under 1. The spread is energy-normalised so it cannot bleach
  // the frame, but at full strength a highlight is debited its whole self and
  // the picture reads as a negative of its own glow.
  field("optics", "post.bloom", "bloom", 0, 0.7, 0.01, (c) => c.post.bloom, (c, v) => (c.post.bloom = v)),
  field("optics", "post.bloomThreshold", "bloom knee", 0.4, 0.95, 0.01, (c) => c.post.bloomThreshold, (c, v) => (c.post.bloomThreshold = v)),
  field("optics", "post.bloomRadius", "bloom radius", 0.004, 0.06, 0.002, (c) => c.post.bloomRadius, (c, v) => (c.post.bloomRadius = v)),

  field("print", "post.misreg", "misregister", 0, 1, 0.01, (c) => c.post.misreg, (c, v) => (c.post.misreg = v)),
  field("print", "post.misregSpread", "plate drift", 0, 0.02, 0.0005, (c) => c.post.misregSpread, (c, v) => (c.post.misregSpread = v)),
  field("print", "post.moire", "moire", 0, 1, 0.01, (c) => c.post.moire, (c, v) => (c.post.moire = v)),
  field("print", "post.moireSpread", "screen delta", 0, 0.35, 0.005, (c) => c.post.moireSpread, (c, v) => (c.post.moireSpread = v)),
  field("print", "post.benday", "living ben-day", 0, 1, 0.01, (c) => c.post.benday, (c, v) => (c.post.benday = v)),
  field("print", "post.krackle", "krackle", 0, 1, 0.01, (c) => c.post.krackle, (c, v) => (c.post.krackle = v)),
  field("print", "post.krackleScale", "krackle cells", 6, 70, 1, (c) => c.post.krackleScale, (c, v) => (c.post.krackleScale = v)),
  field("print", "post.krackleThreshold", "krackle knee", 0.25, 0.95, 0.01, (c) => c.post.krackleThreshold, (c, v) => (c.post.krackleThreshold = v)),
  field("print", "post.bleed", "ink bleed", 0, 1, 0.01, (c) => c.post.bleed, (c, v) => (c.post.bleed = v)),
  field("print", "post.bleedRadius", "bleed radius", 0.5, 4, 0.1, (c) => c.post.bleedRadius, (c, v) => (c.post.bleedRadius = v)),
  field("print", "post.paper", "newsprint", 0, 1, 0.01, (c) => c.post.paper, (c, v) => (c.post.paper = v)),

  field("cycle", "psychedelia", "psychedelia", 0, 1, 0.01, (c) => c.psychedelia, (c, v) => (c.psychedelia = v)),
  field("cycle", "cycleInterval", "interval", 3, 60, 1, (c) => c.cycleInterval, (c, v) => (c.cycleInterval = v)),
  field("cycle", "collage", "collage", 0, 1, 0.01, (c) => c.collage, (c, v) => (c.collage = v)),
  field("cycle", "clearing", "clearing", 0, 1, 0.01, (c) => c.clearing, (c, v) => (c.clearing = v)),
  field("cycle", "clearingInterval", "clearing gap", 40, 480, 5, (c) => c.clearingInterval, (c, v) => (c.clearingInterval = v)),
  field("cycle", "wander", "wander", 0, 1, 0.01, (c) => c.wander, (c, v) => (c.wander = v)),
  field("cycle", "wanderRate", "wander rate", 0.2, 3, 0.05, (c) => c.wanderRate, (c, v) => (c.wanderRate = v)),

  field("audio", "reactivity", "reactivity", 0, 1, 0.01, (c) => c.reactivity, (c, v) => (c.reactivity = v)),
  field("audio", "attack", "attack", 0, 1, 0.01, (c) => c.attack, (c, v) => (c.attack = v)),
  field("audio", "audioLift", "press lift", 0, 1, 0.01, (c) => c.audioLift, (c, v) => (c.audioLift = v)),
  field("audio", "audioLatency", "latency ms", 0, 300, 5, (c) => c.audioLatency, (c, v) => (c.audioLatency = v)),

  // Inert unless `stageKind` is a spatial one, which is not a slider — see the
  // note on StageMode. The rest of the stage is tunable exactly like the flat
  // path, so `?vizdebug=1` reviews a formation the same way it reviews a fold.
  field("stage", "stageDensity", "quad count", 0.25, 4, 0.25, (c) => c.stageDensity, (c, v) => (c.stageDensity = v)),
  field("stage", "stageScale", "quad size", 0.3, 2.5, 0.01, (c) => c.stageScale, (c, v) => (c.stageScale = v)),
  field("stage", "stageFeather", "quad edge", 0, 0.4, 0.01, (c) => c.stageFeather, (c, v) => (c.stageFeather = v)),
  field("stage", "stageOpacity", "quad opacity", 0.05, 1, 0.01, (c) => c.stageOpacity, (c, v) => (c.stageOpacity = v)),
  field("stage", "stageMorph", "morph", 0, 1, 0.01, (c) => c.stageMorph, (c, v) => (c.stageMorph = v)),
  field("stage", "stageMorphRate", "morph rate", 0, 0.06, 0.001, (c) => c.stageMorphRate, (c, v) => (c.stageMorphRate = v)),
  field("stage", "stageBillboard", "billboard", 0, 1, 0.01, (c) => c.stageBillboard, (c, v) => (c.stageBillboard = v)),
  field("stage", "stageBreathe", "breath", 0, 0.6, 0.005, (c) => c.stageBreathe, (c, v) => (c.stageBreathe = v)),
  field("stage", "stageFov", "field of view", 25, 95, 1, (c) => c.stageFov, (c, v) => (c.stageFov = v)),
  field("stage", "stageSpin", "formation spin", -0.4, 0.4, 0.005, (c) => c.stageSpin, (c, v) => (c.stageSpin = v)),
  field("stage", "stageFlight", "flight", -4, 4, 0.05, (c) => c.stageFlight, (c, v) => (c.stageFlight = v)),
  field("stage", "stageSolids", "solids", 0, 4, 1, (c) => c.stageSolids, (c, v) => (c.stageSolids = v)),
  field("stage", "stageAlign", "align to curve", 0, 1, 0.01, (c) => c.stageAlign, (c, v) => (c.stageAlign = v)),
  field("stage", "stageDisplace", "displace", 0, 1.2, 0.01, (c) => c.stageDisplace, (c, v) => (c.stageDisplace = v)),
  field("stage", "stageDisplaceRate", "displace rate", -0.6, 0.6, 0.01, (c) => c.stageDisplaceRate, (c, v) => (c.stageDisplaceRate = v)),
  field("stage", "stageSwirl", "swirl", 0, 1.5, 0.01, (c) => c.stageSwirl, (c, v) => (c.stageSwirl = v)),

  field("director", "weights.rhyme", "rhyme", 0, 1, 0.01, (c) => c.weights.rhyme, (c, v) => (c.weights.rhyme = v)),
  field("director", "weights.clash", "clash", 0, 1, 0.01, (c) => c.weights.clash, (c, v) => (c.weights.clash = v)),
  field("director", "weights.color", "colour", 0, 1, 0.01, (c) => c.weights.color, (c, v) => (c.weights.color = v)),
  field("director", "weights.random", "random", 0, 1, 0.01, (c) => c.weights.random, (c, v) => (c.weights.random = v)),
];

/**
 * Fields a mode switch interpolates. Speed is deliberately left out: it is the
 * viewer's own control, and a preset carrying its authored rate back in would
 * take away a choice they had already made.
 *
 * So is the whole stage group, for the reason `lerpConfigInto` gives below.
 */
const RAMP_FIELDS = CONFIG_FIELDS.filter(
  (entry) => entry.path !== "speed" && entry.group !== "stage"
);

/** The formation's own parameters, which step with the path rather than
 *  crossing it. See `lerpConfigInto`. */
const STAGE_FIELDS = CONFIG_FIELDS.filter((entry) => entry.group === "stage");

/**
 * Write the `from`→`to` crossing at position `t` into `live`, in place. In
 * place because the engine holds the live config by reference and reads it
 * every frame, which is what lets a mode change arrive without restarting the
 * run — the layers already in flight carry on under the new parameters.
 */
export function lerpConfigInto(live: VizConfig, from: VizConfig, to: VizConfig, t: number): void {
  for (const entry of RAMP_FIELDS) {
    const start = entry.get(from);
    const value = start + (entry.get(to) - start) * t;
    // Whole-number fields (layer count, kaleido segments) have no meaningful
    // value in between, so they step rather than slide.
    entry.set(live, entry.step >= 1 ? Math.round(value) : value);
  }
  // The one field with nothing in between: there is no half-way between a flat
  // composite and a formation in perspective. Switched at the midpoint of the
  // ramp rather than at either end, so the cut lands where the crossfade has
  // both presets at half strength and is the least visible thing happening.
  live.stageKind = t < 0.5 ? from.stageKind : to.stageKind;
  /*
   * And the whole group that describes the formation steps with it, rather than
   * crossing the ramp like everything else here.
   *
   * These parameters only mean anything while a formation is on screen, and the
   * formation is on screen for exactly one side of the switch. Interpolated,
   * they spend the half of the ramp before the swap warping an outgoing
   * formation toward numbers authored for a scene it is not, and the half after
   * it sliding an arriving one out of numbers that were never authored for
   * anything — a corridor that appears at a field of view halfway between flat's
   * 55° and the vault's 74° and then keeps opening for another half-second,
   * which reads as the scene rubber-banding into place. Stepped, each formation
   * is drawn at its own authored values for every frame it exists, and the step
   * itself lands where nothing is drawing them.
   */
  const stage = t < 0.5 ? from : to;
  for (const entry of STAGE_FIELDS) entry.set(live, entry.get(stage));
}

function readPath(source: Record<string, unknown>, path: string): unknown {
  let cursor: unknown = source;
  for (const part of path.split(".")) {
    if (typeof cursor !== "object" || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

export interface ParsedConfig {
  config: VizConfig;
  /** Fields present in the input that were clamped or ignored. */
  adjusted: string[];
  unknown: string[];
}

/**
 * Merge a candidate object onto `base`, taking only recognised numeric fields
 * and clamping each to its declared range. Anything else is reported rather
 * than applied — silently accepting an unrecognised key would make a typo look
 * like it worked.
 */
export function mergeConfig(candidate: unknown, base: VizConfig): ParsedConfig {
  const config = cloneConfig(base);
  const adjusted: string[] = [];
  const unknown: string[] = [];

  if (typeof candidate !== "object" || candidate === null) {
    return { config, adjusted, unknown };
  }
  const source = candidate as Record<string, unknown>;
  const known = new Set(CONFIG_FIELDS.map((entry) => entry.path));

  for (const entry of CONFIG_FIELDS) {
    const raw = readPath(source, entry.path);
    if (raw === undefined) continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      adjusted.push(entry.path);
      continue;
    }
    const clamped = Math.min(entry.max, Math.max(entry.min, value));
    if (clamped !== value) adjusted.push(entry.path);
    entry.set(config, clamped);
  }

  // The one non-numeric tunable, so it is taken by hand. An unrecognised kind
  // is reported rather than applied, on the same principle as the rest: a typo
  // that silently ran the flat path would look like the config worked.
  if ("stageKind" in source) {
    if (isStageMode(source.stageKind)) config.stageKind = source.stageKind;
    else adjusted.push("stageKind");
  }

  // Surface stray top-level keys, and stray keys inside the two nested objects.
  for (const [key, value] of Object.entries(source)) {
    if (key === "stageKind") continue;
    if (key === "post" || key === "weights") {
      if (typeof value !== "object" || value === null) {
        unknown.push(key);
        continue;
      }
      for (const nested of Object.keys(value as Record<string, unknown>)) {
        if (!known.has(`${key}.${nested}`)) unknown.push(`${key}.${nested}`);
      }
    } else if (!known.has(key)) {
      unknown.push(key);
    }
  }

  return { config, adjusted, unknown };
}

export type ConfigJsonResult =
  | { ok: true; parsed: ParsedConfig }
  | { ok: false; error: string };

export function parseConfigJson(raw: string, base: VizConfig): ConfigJsonResult {
  let candidate: unknown;
  try {
    candidate = JSON.parse(raw);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Invalid JSON" };
  }
  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) {
    return { ok: false, error: "Expected a JSON object" };
  }
  return { ok: true, parsed: mergeConfig(candidate, base) };
}

// --- Device caps (§7) -------------------------------------------------------

/**
 * `view` is the window the run is actually being drawn in, which is not always
 * this one — a run shown on a second display is measured there. Defaults to
 * this window, so every caller that only has one keeps reading the same answer.
 */
export function isMobile(view: Window | null = defaultView()): boolean {
  if (!view) return false;
  return view.matchMedia("(pointer: coarse)").matches || view.innerWidth <= 620;
}

function defaultView(): Window | null {
  return typeof window === "undefined" ? null : window;
}

/**
 * Memoised, because the audio path asks this every frame. Only the
 * `MediaQueryList` is kept — `matches` is read live off it, so a preference
 * changed mid-run is still honoured on the next frame.
 */
let motionQuery: MediaQueryList | null | undefined;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  if (motionQuery === undefined) {
    motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  }
  return motionQuery?.matches ?? false;
}

/**
 * The ceiling `attack` is held under when the reader has asked for reduced
 * motion — §6 of `docs/visualizer-audio-reach.md`, and the one obligation left
 * outstanding by §5 of the audio plan.
 *
 * That plan asked for `reactivity` to be capped. Capping `attack` instead is
 * strictly better and is the whole argument for splitting the two: a capped
 * reactivity is a piece that stops following the music, where a capped attack is
 * a piece that still follows it and does so on the bar rather than on the beat.
 * What reduced motion is a request about is velocity, and velocity is exactly
 * what this axis moves — the fast row's parameters have none on screen, but the
 * *rate* at which the whole response changes is what makes a composition feel
 * jumpy, and at this cap nothing in it can change faster than a bar.
 *
 * A cap rather than a scale, so a preset that already asked for less keeps it.
 */
export const REDUCED_MOTION_ATTACK = 0.15;

/**
 * The three named points over the `reactivity` × `attack` plane — what §6 of the
 * reach document expects to actually ship, with the sliders behind them for
 * anybody who wants the space between.
 *
 * Two knobs are the honest description of the mechanism and are a poor thing to
 * hand somebody who only wants the run to answer the music differently. These
 * are the corners worth having: a piece that breathes over bars and never
 * twitches, the middle, and one that takes every hit. They set both fields
 * together because the interesting moves across this plane are diagonal — a
 * sharper response is usually also wanted deeper.
 */
export interface AudioCharacter {
  id: string;
  label: string;
  hint: string;
  reactivity: number;
  attack: number;
}

export const AUDIO_CHARACTERS: readonly AudioCharacter[] = [
  {
    id: "breathe",
    label: "breathe",
    hint: "Drifts faster and slower with the music, and ignores single hits. The calm one, and what a reduced-motion preference gets whichever of these is chosen.",
    reactivity: 0.65,
    attack: 0.1,
  },
  {
    id: "groove",
    label: "groove",
    hint: "The default. Motion quickens with the bass, and drums show as light and ink.",
    reactivity: 0.75,
    attack: 0.7,
  },
  {
    id: "punch",
    label: "punch",
    hint: "Every channel fully open, accents included.",
    reactivity: 0.95,
    attack: 1,
  },
];

/** Which character a config currently sits on, if any. Quantised to the
 *  sliders' own step, so a value dragged onto one counts as arriving at it. */
export function audioCharacterOf(config: VizConfig): string | null {
  return (
    AUDIO_CHARACTERS.find(
      (entry) =>
        Math.abs(entry.reactivity - config.reactivity) < 0.005 &&
        Math.abs(entry.attack - config.attack) < 0.005
    )?.id ?? null
  );
}

export function effectiveAttack(attack: number): number {
  const value = Number.isFinite(attack) ? Math.min(1, Math.max(0, attack)) : 0;
  return prefersReducedMotion() ? Math.min(value, REDUCED_MOTION_ATTACK) : value;
}

export interface DeviceCaps {
  /** Texture pool size. All 211 panels at full res would be hundreds of MB. */
  texturePoolSize: number;
  /** Longest edge of a decoded texture, px. */
  textureMaxEdge: number;
  /**
   * Internal resolution multiplier the run *starts* at. Not the one it stays
   * at: the engine's governor moves the live scale within
   * `[minRenderScale, maxRenderScale]` from here (see `VizEngine.governQuality`).
   */
  renderScale: number;
  /**
   * How far *up* the governor may climb — the ceiling, which on mobile is a
   * different number from the opening scale above.
   *
   * They were one field, and that made the phone's conservative opening its
   * permanent resolution: a device holding thirty cleanly had nowhere to spend
   * the headroom it was demonstrating, because the value it started under was
   * also the value it could never pass. The two answer different questions —
   * where a run should begin, before anything is known about the device, and
   * where it may end up once a minute of clean frames has said something.
   *
   * Raising this cannot cost a slow device anything, which is the point: the
   * governor only steps up after `GOVERNOR_RAISE_SAMPLES` consecutive good
   * samples, and gives the ground back in bigger strides than it took it.
   */
  maxRenderScale: number;
  /**
   * How far down the governor may push. The post chain is fill-bound almost
   * everywhere — one 1400-line fragment over every pixel — so resolution is the
   * only knob that buys frame time in proportion to itself, and on a phone that
   * is thermally throttling it is the difference between a slow composition and
   * a stuttering one.
   *
   * The floor is where that stops being true. Under about 0.6 the compositor is
   * resampling by more than 2× to reach the panel's native pixels, and that cost
   * *rises* as the buffer shrinks — so the last steps down buy less and less
   * frame time while spending sharpness linearly. A run pinned here is a run
   * whose bottleneck is not fill, and the answer to it is somewhere else.
   */
  minRenderScale: number;
  /**
   * Frames per second the loop paces itself to, or 0 for "whatever rAF offers".
   *
   * Capped on mobile because a ProMotion iPhone hands out 120Hz callbacks, and
   * a frame chain that takes 12ms is *comfortable* at 60 and permanently late
   * at 120 — where the miss pattern alternates rather than settling, which reads
   * as juddering rather than as slow.
   *
   * Held at 30 rather than 60 for the same reason one rung further down, and the
   * evidence is the governor rather than the rate: at a 60 target the raise
   * threshold is 57fps sustained across four samples, which a phone whose
   * smoothed rate swings at all can never clear — so it walks to
   * `minRenderScale` and stays there, and the floor becomes the device's
   * resolution by default. At 30 the thresholds are 24.6 and 28.5, the budget is
   * 33ms rather than 16.6, and the governor can settle somewhere in its range
   * instead of at the bottom of it. The composition drifts at rates that do not
   * need 60; a steady 30 reads better than an alternating 18-to-60.
   */
  maxFps: number;
  /** Gray–Scott steps per frame. Four settles the chemistry faster than two;
   *  two is four quarter-res passes a phone does not spend. */
  reactSteps: number;
  /** GPU texture uploads allowed in a single frame — see `TexturePool.flush`. */
  uploadsPerFrame: number;
  /** Shards composited in a single pass; more than this ping-pongs in batches. */
  maxShardsPerPass: number;
  /**
   * Ceiling on the panels a spatial formation may hold resident at once — its
   * slots and its solids together. Deliberately under `texturePoolSize`: the
   * panels queued to replace them have to decode somewhere, and a stage that
   * filled the pool would evict a slot that is on screen to make room for its
   * own successor.
   *
   * A ceiling rather than the count: what a formation actually asks for is
   * `SpatialScene.panels`, which is a compositional decision and comes out well
   * under this on every device. The cap only bites if the density knob is pushed.
   */
  stagePanels: number;
  /** Ceiling on the quads bound to each of those panels. Instances are a vertex
   *  cost rather than a fill one, so this is generous — but the scenes ask for a
   *  couple, because the cost that matters is legibility, not throughput. */
  stagePerSlot: number;
}

export function deviceCaps(view: Window | null = defaultView()): DeviceCaps {
  const mobile = isMobile(view);
  const dpr = view?.devicePixelRatio || 1;
  const startScale = mobile ? 0.85 : Math.min(dpr, 1.5);
  return {
    texturePoolSize: mobile ? 8 : 16,
    // No longer split by device. Mobile's 768 was chosen against a phone that
    // drew into a 334px buffer, where it was already oversampled; the ceiling
    // below can put twice that many pixels under a crop, and the scenes crop to
    // as little as 0.4 of the source — a 307px region magnified onto half a
    // frame, which is a softness no render scale can undo. The cost is upload
    // and VRAM rather than fill: mipmaps and anisotropy are on these textures,
    // so what a frame pays to sample one is unchanged. The phone's pool is
    // eight, so this is ~45MB where it was ~25MB.
    textureMaxEdge: 1024,
    // Mobile starts a shade under its own CSS resolution rather than at it. The
    // governor would find this within a couple of seconds anyway; starting here
    // means the opening of a run — which is the part a viewer judges it on — is
    // not the part that stutters.
    renderScale: startScale,
    // And climbs from there, on a phone that earns it, to somewhere above its
    // own CSS resolution — which is still a long way under the panel's native
    // pixels, since a phone that reports a scale of 1 is handing three device
    // pixels to each of them. Bounded by the DPR because supersampling past what
    // the compositor can show is fill spent on nothing.
    // Never under the opening scale: a device reporting a DPR below it would
    // otherwise hand the governor a ceiling it was already above.
    maxRenderScale: Math.max(startScale, mobile ? Math.min(dpr, 1.25) : startScale),
    minRenderScale: mobile ? 0.65 : 0.75,
    maxFps: mobile ? 30 : 0,
    reactSteps: mobile ? 2 : 4,
    uploadsPerFrame: 1,
    maxShardsPerPass: 12,
    stagePanels: mobile ? 5 : 13,
    // Room for the density knob to be pushed a long way past what the scenes ask
    // for, and no further. The real limit here is overdraw — every quad is
    // transparent, none of them occlude, and they are now large enough that a few
    // of them cover the frame — so the phone's ceiling is cut harder than its
    // pool size alone would suggest.
    stagePerSlot: mobile ? 10 : 20,
  };
}

// --- Safety (§7) ------------------------------------------------------------

/** No full-screen luminance flash above this rate, ever. Enforced in the
 *  engine rather than per-scene so a future preset cannot opt out. */
export const MAX_FLASH_HZ = 3;
export const MIN_FLASH_INTERVAL = 1 / MAX_FLASH_HZ;
/** Ceiling on how fast global exposure may move, per second. */
export const MAX_EXPOSURE_SLEW = 1.2;
/**
 * Ceiling on how fast live audio may move anything that reaches frame
 * luminance, per second. A full swing takes about a third of a second, which is
 * a swell rather than a flash at any tempo — see `SafetyGovernor.clampAudioDrive`.
 */
export const MAX_AUDIO_SLEW = 3;
/** A full-bleed layer may never fade faster than this, in *real* seconds. */
export const MIN_FULLBLEED_FADE = 0.6;
/**
 * The same floor expressed in clock seconds, which is what a scene authors a
 * fade in. Scaled by the speed ceiling rather than the current speed, because
 * the speed control can be raised at any moment — including mid-fade — and a
 * floor that only held at the speed the shard was born at would not be a floor.
 */
export const MIN_FULLBLEED_FADE_CLOCK = MIN_FULLBLEED_FADE * VIZ_MAX_SPEED;
/**
 * A cycled effect may never ramp in or out faster than this, in *real*
 * seconds. Several of them (solarize, feedback surges, posterize) move whole
 * frame luminance, so an effect that snapped on would be a flash by another
 * name — the rate limit is what keeps them a swell instead. Expressed in clock
 * seconds against the speed ceiling for the same reason as the fade floor.
 */
export const MIN_EFFECT_RAMP = 1.5;
export const MIN_EFFECT_RAMP_CLOCK = MIN_EFFECT_RAMP * VIZ_MAX_SPEED;
/**
 * How long a mode switch takes to cross from one preset to the next, in real
 * milliseconds. A mode change moves exactly the parameters MIN_EFFECT_RAMP
 * exists to govern — feedback, posterize, solarize, kaleido — so it is held to
 * the same floor instead of snapping the frame over to the new preset.
 */
export const MODE_SWITCH_MS = Math.max(1600, MIN_EFFECT_RAMP * 1000);
/**
 * How long the crossing between the two composition paths takes, in clock
 * seconds — see `VizHandover`.
 *
 * The fade floor exactly, and not a length chosen for how it looks. What this
 * dissolve moves is the whole frame from one picture to a different one, which
 * is the single largest luminance excursion the engine can make, so it runs at
 * the slowest rate §7 asks for and no faster. In clock seconds for the fade
 * floor's own reason: the incoming path's opening is authored on the same clock,
 * and the two have to stay complements of each other at every speed.
 */
export const MODE_HANDOVER_CLOCK = MIN_FULLBLEED_FADE_CLOCK;
