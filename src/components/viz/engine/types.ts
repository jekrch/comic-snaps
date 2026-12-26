import type { Panel } from "../../../types";

/** Axis-aligned rectangle. Interpretation depends on the field:
 *  `srcRect` is in texture uv (0..1); `dstRect` is in aspect-corrected
 *  screen space where y spans 0..1 and x spans 0..aspect. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Blend modes are resolved in the fragment shader, not via gl.blendFunc, so
 *  the non-separable ones (overlay, hard-light) are available too. The numeric
 *  values are the shader's switch codes — keep in sync with `blendCode()`. */
export type BlendMode =
  | "normal"
  | "screen"
  | "lighten"
  | "difference"
  | "exclusion"
  | "overlay"
  | "hard-light"
  | "multiply";

const BLEND_CODES: Record<BlendMode, number> = {
  normal: 0,
  screen: 1,
  lighten: 2,
  difference: 3,
  exclusion: 4,
  overlay: 5,
  "hard-light": 6,
  multiply: 7,
};

export function blendCode(mode: BlendMode): number {
  return BLEND_CODES[mode];
}

/**
 * Whether a blend needs something beneath it to mean anything.
 *
 * Overlay, hard-light and multiply all take their light from the base, so over
 * an empty frame they collapse to black (hard-light to a darkened copy) — which
 * during a crossfade reads as a layer dropping out rather than as a blend. Both
 * backends therefore lean these back toward a plain layer by how much of the
 * stack is actually beneath them: see `presenceAfter`.
 */
export function needsBase(mode: BlendMode): boolean {
  return mode === "overlay" || mode === "hard-light" || mode === "multiply";
}

/**
 * How much of the frame is covered once a layer at `opacity` has been laid over
 * `presence` — the running coverage both backends walk up the stack with. Every
 * layer counts, whatever its blend, because whatever it did the frame now has
 * something in it.
 */
export function presenceAfter(presence: number, opacity: number): number {
  return 1 - (1 - presence) * (1 - Math.min(1, Math.max(0, opacity)));
}

/** CSS `mix-blend-mode` equivalents, for the fallback backend. */
export const CSS_BLEND: Record<BlendMode, string> = {
  normal: "normal",
  screen: "screen",
  lighten: "lighten",
  difference: "difference",
  exclusion: "exclusion",
  overlay: "overlay",
  "hard-light": "hard-light",
  multiply: "multiply",
};

export type MaskKind = "hard" | "feather";

/**
 * A tone level applied to a layer's source before tint and blend: `c * gain +
 * lift`, clamped. Collapsed to a single mul-add on purpose — the per-panel
 * decision is made once on the CPU from metadata that is already loaded, so
 * every backend pays two instructions for it and nothing has to read the frame
 * back. Built by `levelsFor`.
 */
export interface Levels {
  gain: number;
  lift: number;
}

/** The panel composited exactly as it was drawn. */
export const IDENTITY_LEVELS: Levels = { gain: 1, lift: 0 };

/** Fade in -> hold -> fade out, in seconds, scaled to fit `lifetime`. */
export interface Curve {
  fadeIn: number;
  fadeOut: number;
  /** Peak opacity reached during the hold. */
  peak: number;
}

/**
 * One on-screen instance of a crop of one panel.
 *
 * Motion is expressed as a from/to pair per animated property, evaluated by
 * `resolveShard` at the current time. That keeps the shard a pure value —
 * the director never has to mutate it after birth, and a scene preset is just
 * a function that produces these.
 */
export interface Shard {
  id: number;
  panelId: string;
  /** uv sub-rectangle of the source image — this is the "out of context" crop. */
  srcFrom: Rect;
  srcTo: Rect;
  /** Where it lands on screen, in aspect-corrected units. */
  dstFrom: Rect;
  dstTo: Rect;
  rotFrom: number;
  rotTo: number;
  blendMode: BlendMode;
  /** Levelled toward a common key before tint and blend. Fixed at birth. */
  levels: Levels;
  tint: [number, number, number];
  tintAmount: number;
  opacityCurve: Curve;
  /** Engine clock seconds. */
  bornAt: number;
  lifetime: number;
  mask: MaskKind;
  /** Edge softness in local uv, 0..0.5. Ignored when `mask` is "hard". */
  feather: number;
  /** Eases the from->to interpolation. Identity when omitted. */
  ease?: (t: number) => number;
  /**
   * Clock second the reader stepped the run past this shard, if they did. It
   * leaves over one fade from wherever it had got to rather than serving out
   * its lifetime — and it leaves by opacity alone: the trajectory is still read
   * off `bornAt` and `lifetime`, so a retired layer drifts out of the frame
   * instead of jumping to a pose it had not reached yet.
   */
  retiredAt?: number;
}

/** Three components, in the same tuple style as `tint`. */
export type Vec3 = [number, number, number];

/** A shard collapsed to its state at one instant — what a backend draws. */
export interface DrawShard {
  panelId: string;
  srcRect: Rect;
  dstRect: Rect;
  rotation: number;
  blendMode: BlendMode;
  levels: Levels;
  tint: [number, number, number];
  tintAmount: number;
  opacity: number;
  feather: number;
}

// --- The spatial stage ------------------------------------------------------
//
// Everything above is a flat quad: `DrawShard` is an axis-aligned rectangle in
// stage space, and no amount of uv warping in the post chain can give it depth.
// The types below are the parallel contract for the scenes that are actually
// three-dimensional — quads placed in a formation, seen through a real camera,
// with solids that occlude them.
//
// The split runs along the same seam as the rest of the engine: the director
// emits a value, a backend consumes it. The CSS fallback simply has no answer
// for perspective, so it ignores `VizFrame.stage` entirely and the director
// never selects a spatial scene while that backend is live.
//
// One deliberate asymmetry with `DrawShard`. A formation is a standing
// arrangement that panels flow *through*, so where each quad sits, how large it
// is and what it crops are the same answer on every frame of a run — rebuilding
// that list sixty times a second would put the whole formation through the
// allocator to say nothing new. Instead the static half lives in a
// `StageLayout` stamped with a revision, uploaded once and again only when the
// arrangement genuinely changes; the per-frame half is the camera, a few
// scalars, and one entry per resident panel.
//
// The counts here are deliberately small — a handful of panels wearing a handful
// of large quads each, not a cloud of confetti. A formation of hundreds of small
// crops is legible as texture rather than as pages: the eye reads a busy grain
// and no individual image, which is the opposite of the point. So a scene
// declares the few quads it wants (`SpatialScene.panels` × `perPanel`) and makes
// each one big enough to be read as a piece of a comic.
//
// Taken to its conclusion, that argument ends with no quads at all, and for four
// of the five scenes it did. A quad has a rim; a rim sliding past the eye is an
// object being handed to the viewer; and a handful of them placed in a dark
// frame leaves the frame mostly dark, which is a property of the arrangement
// that no amount of pacing can fix. `ShellDraw` and `SurfaceDraw` below are what
// those scenes are built on instead — one continuous surface with no edge in it
// anywhere, papered with crops of the resident page.

/**
 * Which spatial scene is running.
 *
 * Four of the five are one continuous *surface* — see `SurfaceDraw` — and the
 * fifth is the corridor, which is one too. Only `shatter` still arranges quads,
 * and only for the pieces that have genuinely broken off a body.
 */
export type StageKind = "vault" | "prism" | "drape" | "band" | "shatter";

/**
 * Static per-instance geometry for the quads bound to one panel slot.
 *
 * Two positions and two normals per instance rather than one: the formations
 * are authored as a pair and morphed between in the vertex shader, so the
 * arrangement can breathe from a spiral into a sphere — or a tube into a
 * cavern — without any of this being recomputed. Parallel arrays of primitives
 * because they go to the GPU as instanced attributes verbatim.
 */
export interface SlotLayout {
  count: number;
  /** 3 per instance: position in the first formation. */
  posA: Float32Array;
  /** 3 per instance: the direction the quad faces in the first formation. */
  nrmA: Float32Array;
  posB: Float32Array;
  nrmB: Float32Array;
  /**
   * 3 per instance: which way is "along" for this quad, in each formation.
   *
   * The normal alone fixes the plane a quad lies in but not its roll within it,
   * and the vertex shader's fallback — cross a world up against the normal —
   * gives a roll that has nothing to do with the formation. That is invisible
   * for a scatter and fatal for a ribbon, where consecutive quads have to share
   * an axis or the strip shears into confetti. Read only when `StageFrame.align`
   * is above zero; every formation still supplies it, defaulted off the normal.
   */
  tanA: Float32Array;
  tanB: Float32Array;
  /** 4 per instance: half-size, in-plane tilt, breath rate, breath phase. */
  quad: Float32Array;
  /** 4 per instance: crop x, y, w, h in source uv — the out-of-context fragment. */
  crop: Float32Array;
}

export interface StageLayout {
  /** Bumped when the arrangement changes. Backends re-upload on a change and
   *  do nothing at all otherwise, which is the point of the whole split. */
  revision: number;
  slots: SlotLayout[];
}

/**
 * The panel currently bound to one slot. Parallel to `StageLayout.slots` by
 * index: a slot is a fixed set of quads that panels flow through, so a panel
 * change re-textures the quads where they stand rather than moving them.
 */
export interface StageSlotDraw {
  panelId: string;
  /** Crossfade of the whole slot as one panel gives way to the next. */
  opacity: number;
  levels: Levels;
  tint: Vec3;
  tintAmount: number;
  /** Source image aspect, so a portrait page is not squared off by its quad. */
  aspect: number;
}

/**
 * A tube of wallpaper around the camera — a formation that is one continuous
 * *surface* rather than a set of quads.
 *
 * The reason it exists at all is that a corridor built from quads is a corridor
 * built from postcards. However large each one is, a quad has a rim, and a rim
 * moving past the eye is an object passing the viewer; a dozen of them is a dozen
 * objects flying at the camera, which is exactly the busy, cluttered reading that
 * separate crops on a tube wall cannot escape. A tube has no rim. One page wrapped
 * twice around it is a wall of comic art with no edges in it anywhere, and at that
 * point the frame is *made of* one image rather than tiled with many.
 *
 * The other thing it buys is that nothing moves. The geometry stands still around
 * the camera and the wallpaper's own coordinates scroll, so the flight is entirely
 * in the texture: there is no depth at which something arrives, and therefore
 * nothing that can pass through the viewer. Foreshortening does the rest — a
 * pattern scrolling down a tube in perspective accelerates as it approaches, which
 * is the whole of what reads as flight.
 *
 * Textured per slot, from the same `StageFrame.slots` the quads use, so a panel
 * handover is a crossfade of the entire wall. See the note in the vault preset
 * about why its two slots have to sum to one.
 */
export interface ShellDraw {
  /** Radius of the tube at its widest, world units. */
  radius: number;
  /** How far down -z it reaches before the fog has taken it entirely. */
  length: number;
  /** How far behind the camera the mouth sits. Non-zero so the open end is
   *  always outside the frustum, however far the camera sways off the axis. */
  back: number;
  /** 0 is a straight corridor; 1 pinches both ends and opens the middle into a
   *  cavern. The morph knob, for a formation that has no second arrangement. */
  profile: number;
  /** Copies of the image around the circumference. One or two: this is the knob
   *  that decides whether the wall is a page or a pattern. */
  tiles: number;
  /**
   * Turn of the wallpaper over the tube's length, radians. A helical wrap, so
   * the flight has a twist in it without the camera rolling.
   *
   * A depth, not a heading: this shears the wall rather than rotating it, so an
   * integrated rate handed straight to it winds without limit and eventually
   * tears the surface apart. A scene wanting a continuous turn here has to spend
   * it as the phase of a bounded wrap — see the vault's `TWIST_MAX`.
   */
  twist: number;
  /** Distance scrolled along the tube, world units. Integrated `travel`, and
   *  folded into one mirrored repeat by the pass before it reaches the shader. */
  scroll: number;
  /** Radial ripple amplitude, world units — the corridor breathing. */
  ripple: number;
  /** Spatial frequency of that ripple, cycles per world unit. */
  rippleScale: number;
  /** Travel of the ripple. Integrated, like every other rate. */
  ripplePhase: number;
}

/**
 * Which parameterisation the surface pass sweeps its grid into.
 *
 * Three, and they are three *topologies* rather than three shapes — everything
 * else about a surface is a uniform. A closed body of revolution can be a
 * six-sided drum, a gem or a sphere without changing branch; a drape is the same
 * grid left flat; a band is it swept along a curve. Anything expressible as one
 * of the three is a scene, not a code change.
 */
export type SurfaceBody = "body" | "drape" | "band";

/**
 * One continuous surface, papered with crops of the resident page.
 *
 * The generalisation of `ShellDraw`, and it exists for the reason that one does:
 * a formation of separate quads is a formation of separate *rims*, and however
 * large the quads are the frame reads as a scatter of cards in the dark with
 * most of it empty. A surface has no rim in it anywhere, so the frame is made of
 * comic art rather than sprinkled with it. The vault proved the point on a tube;
 * this is the same trade taken to shapes that can be seen from outside.
 *
 * The other half of it is the crops. The surface is divided into `cells` — the
 * sides of the drum, the segments of the band — and each cell draws its own
 * sub-rectangle of the *same* page, chosen by a hash of the cell. So a rotating
 * body is one page seen as a dozen unrelated details at once, which is the "out
 * of context" reading the flat path gets from scattering shards, except that
 * here the pieces are the faces of an object instead of debris around one.
 *
 * Textured per slot from `StageFrame.slots`, exactly as the shell is: a panel
 * handover is a crossfade of the whole object, so the scenes that use it declare
 * `sequential` residency and their slot opacities sum to one.
 */
export interface SurfaceDraw {
  body: SurfaceBody;
  /** Where the shape sits, before the formation's own spin. */
  position: Vec3;
  /** Its own turn, on top of that spin. */
  rotation: Vec3;
  /** x: radius, or half-width for a drape and half-width across a band.
   *  y: half-height, or the drape's half-height.
   *  z: the swept curve's own scale. Unread by the other two. */
  size: Vec3;
  /** Sides around a closed body — read against `round`. */
  sides: number;
  /** Section of a closed body: 0 is a flat-sided polygon, 1 a circle. */
  round: number;
  /** Profile along its axis. 1 is a bipyramid — a cut gem — 2 is a sphere, and
   *  anything above about 4 is a drum with nearly flat ends. */
  cap: number;
  /** A helical shear of a body's facets, the Möbius turns of a band, and the
   *  curl of a drape. One knob because all three are the same gesture: the
   *  surface twisting away from the shape it would otherwise hold. */
  twist: number;
  /**
   * How far each cell's plate swells off the body, world units.
   *
   * Smooth to zero at the cell's own edges rather than a rigid displacement, so
   * the surface stays continuous while the plates lift — the object opens into
   * segmented armour with dark valleys between the pieces instead of coming
   * apart into geometry that has to be torn. The gutter falls in those valleys,
   * which is what makes them read as gaps.
   */
  burst: number;
  /** Undulation amplitude, world units — travelling waves in the surface. */
  ripple: number;
  /** Spatial frequency of those waves, cycles per world unit. */
  rippleScale: number;
  /** Their travel. Integrated, like every other rate. */
  ripplePhase: number;
  /** Crop cells around and along. Few: a cell is a face of the object, and a
   *  face too small to be read is the busy grain these scenes exist to avoid. */
  cells: [number, number];
  /** Roughly how wide one cell is against how tall, on the surface. The crop's
   *  proportions are matched to it so the page is never stretched. */
  cellAspect: number;
  /** How much of the page one cell shows, 0..1. Low is a tight detail. */
  zoom: number;
  /** Dark border around each cell, in cell units. Reads as the gutter between
   *  panels, which is the one edge worth having on a surface with no rim. */
  gutter: number;
  /** Strength of the grazing rim light — the cue that says the shape is round. */
  rim: number;
  /** Closed, so only the near side is drawn. False for the open surfaces, which
   *  are lit from whichever side happens to face the eye. */
  solid: boolean;
  /** Torus knot winding for a band: turns around the ring, turns around the
   *  tube. Unread by the other two. */
  knot: [number, number];
}

export type SolidShape = "torus" | "box";

/** A solid drifting in the middle distance. Opaque, and the only thing in the
 *  frame that writes depth — which is what lets it eclipse the quads behind it. */
export interface SolidDraw {
  shape: SolidShape;
  panelId: string;
  position: Vec3;
  rotation: Vec3;
  scale: number;
  opacity: number;
  levels: Levels;
  tint: Vec3;
  tintAmount: number;
}

/** Everything a backend needs to draw one frame of a spatial scene. */
export interface StageFrame {
  kind: StageKind;
  layout: StageLayout;
  /** One per `layout.slots`, same order. */
  slots: StageSlotDraw[];
  /**
   * The wallpaper tube, when the scene is one. Exclusive with the quads in
   * practice — a scene that has a shell asks for no quads at all — but not by
   * type: the two draw from the same slot list, so a formation that wanted both
   * would already work.
   */
  shell: ShellDraw | null;
  /**
   * The papered surface, when the scene is built on one. Null for the vault,
   * which has its own tube, and null for a scene that is only quads.
   *
   * Not exclusive with the quads, and one scene depends on that: `shatter` is a
   * body coming apart *and* the pieces that have already left it, which is a
   * surface and a formation drawn from the same slots — the same page on both,
   * because they were the same page.
   */
  surface: SurfaceDraw | null;
  solids: SolidDraw[];
  /** Clock seconds — the per-instance breath is a function of it. */
  time: number;
  /** 0..1 between the layout's two formations. */
  morph: number;
  /** How strongly quads turn to face the camera rather than sit on the
   *  formation's own surface. 0 is wallpaper, 1 is a swarm of billboards. */
  billboard: number;
  /**
   * How strongly a quad's roll follows the formation's own "along" direction
   * rather than a world up vector. 0 is every previous formation, unchanged; 1
   * is a ribbon, where the strip only reads as a strip because consecutive
   * quads agree about which way is along it.
   */
  align: number;
  /** Global multiplier on every quad's size. */
  scale: number;
  /**
   * Edge softness of a quad, in its own uv, 0..0.5.
   *
   * Per frame rather than a constant of the pass because at these sizes the edge
   * is a compositional element rather than an anti-aliasing detail. A quad that
   * fills half the frame has a border long enough to read as a *cut*, and the
   * scenes disagree about whether they want one: a corridor wall is a page and
   * wants its edge, where a drifting shard wants to dissolve into the ones
   * around it.
   */
  feather: number;
  /**
   * Vertex displacement along each quad's own normal, in world units.
   *
   * The one thing on this list that a uv warp structurally cannot express: the
   * surface genuinely leaves its arrangement, so a sheet swelling toward the
   * camera passes *through* the sheet in front of it rather than being composited
   * over it. Applied to the morphed position, so it rides whatever the formation
   * is already doing instead of replacing it.
   */
  displace: number;
  /** Spatial frequency of that displacement, cycles per world unit. */
  displaceScale: number;
  /** Travel of the displacement wave. Integrated, like every other rate. */
  displacePhase: number;
  /**
   * Curl-noise scatter, in world units. Divergence-free by construction, which
   * is what makes it read as a current carrying the quads rather than as each
   * one being pushed somewhere on its own.
   */
  swirl: number;
  /** Spatial frequency of that noise. Large is a fine boil, small is a drift. */
  swirlScale: number;
  /** Rate of the per-instance opacity breath, cycles per clock second. */
  breathe: number;
  /** Euler rotation of the whole formation. Carries the roll as well as the
   *  turn: rolling the camera would fight `lookAt`, and for a formation this
   *  symmetric the two are the same picture. */
  spin: Vec3;
  eye: Vec3;
  look: Vec3;
  /** Vertical field of view, degrees. The knob that says how much this reads
   *  as perspective rather than as a flat arrangement seen from far away. */
  fov: number;
  /**
   * Length the formation repeats over along its own z, or 0 for no repeat.
   * A finite ring of instances wrapped by this is an endless tube: the flight
   * is `travel` moving through it rather than the camera going anywhere, so it
   * never runs out of tunnel and never accumulates a coordinate.
   */
  wrap: number;
  /** Distance travelled through that repeat. Integrated, like every other rate. */
  travel: number;
  /** Quads nearer than this fade back out, so nothing pops at the camera. */
  fogNear: number;
  /** Distance at which a quad has faded entirely into the background. */
  fogFar: number;
}

/** Post-processing parameters. Every effect is gated by its own amount so a
 *  zeroed field costs one uniform compare in the shader. */
export interface PostParams {
  /** How much of the previous frame bleeds through. 0 disables the pass. */
  feedbackAmount: number;
  feedbackScale: number;
  feedbackRotate: number;
  /**
   * Samples the trail in log-polar instead of by rotate-and-scale, wrapping the
   * log radius so the trail folds back into itself. Same cost as the zoom it
   * replaces, and the difference is a corridor rather than a spiral smear: a
   * scaled trail recedes and is gone, where a wrapped one arrives again from
   * the outside forever.
   *
   * Takes its stride from `drostePeriod` and `drosteInner` rather than carrying
   * its own, so a frame running both the regress and the corridor has them agree
   * about how far apart the copies sit.
   */
  feedbackDroste: number;
  halftone: number;
  halftoneScale: number;
  chroma: number;
  posterize: number;
  vignette: number;
  /** Global multiplier, slew-limited by the safety governor. */
  exposure: number;
  hueShift: number;
  /**
   * Channel level at which the frame's landing starts rolling off. 1 leaves
   * only the gamut fit.
   *
   * The last thing that touches the picture, and the guard against overlapping
   * brights reading as one flat white rather than as the pictures that made
   * them — see `land()` in the post shader.
   */
  shoulder: number;

  // --- Reparameterisation ---------------------------------------------------
  // The maps that change what the frame's coordinates *mean* before anything
  // else reads them. They run ahead of the symmetry folds so that the folds —
  // and therefore the seams — are still drawn in screen space, where they
  // close cleanly.
  /** Log-polar regress: the frame repeats into itself, forever. */
  droste: number;
  /** Innermost radius of the repeating annulus, in stage units. */
  drosteInner: number;
  /** Log-radii per repeat. Larger is a longer stride between copies. */
  drostePeriod: number;
  /**
   * Shear of the log strip, in repeats per turn. 0 is concentric rings; whole
   * numbers are a spiral whose seam closes on itself, and anything between
   * leaves a visible step where the ring wraps.
   */
  drosteTwist: number;
  /** How fast the regress crawls inward, log-radii per clock second. Signed,
   *  and integrated into `VizFrame.phases` for the same reason as the fold. */
  drosteSpin: number;
  /** Perspective flight: screen radius becomes depth down an infinite tube. */
  tunnel: number;
  /** Distance scale of that tube. Larger pushes the vanishing point away. */
  tunnelDepth: number;
  /** Travel down the tube, depth units per clock second. Signed; integrated. */
  tunnelSpin: number;

  /**
   * A Möbius slide: the frame translated *within a disc that contains it*,
   * with the disc's rim pinned.
   *
   * The third reparameterisation, and unlike the other two it does not redefine
   * what the frame's radius means — it moves the picture sideways in a geometry
   * where sideways decays toward the edge. Content near the centre swings by
   * half a frame while content at the corners barely stirs, and no part of it
   * rotates about the viewer. Nothing else in this chain makes that motion:
   * every other map here is radial or angular about the centre.
   *
   * Conformal everywhere, which is the property being bought. A map that
   * preserves angles can be pushed enormously far while every neighbourhood
   * still looks like itself — rotated and rescaled, never sheared into mush —
   * and that is the only mechanism by which a frame stays coherent under
   * genuinely violent distortion.
   *
   * Restricted to the *automorphisms of a disc*, `z -> (z - a)/(1 - conj(a)z)`
   * with the disc drawn a little larger than the frame, and both halves of that
   * restriction are load-bearing:
   *
   * - A general Möbius transformation has a pole — a point where the whole
   *   plane collapses — and a pole crossing the frame is every legibility
   *   failure at once. A disc automorphism's pole sits at `1/conj(a)`, outside
   *   the disc by construction, so with the frame inside the disc the pole is
   *   not merely avoided but *unreachable*. There is no epsilon in the shader
   *   because there is no division that can approach zero.
   * - The Jacobian is `(1 - |a|^2)/|1 - conj(a)z|^2`, which over a frame that
   *   fills the fraction `MOBIUS_FIT` of the disc is bounded in closed form.
   *   At the deepest slide the cycler draws it stays inside the readable band —
   *   see the shader, where both bounds are worked out.
   *
   * Identity at zero *exactly*, and by a better route than the rest of the pool
   * takes: the amount scales `a` rather than blending between two coordinates,
   * so every value of it is a genuine automorphism rather than a mixture of
   * one and the identity. §9's warning about blending toward an unbounded remap
   * cannot apply, because nothing here is ever blended.
   */
  mobius: number;
  /** How far the slide goes, as a fraction of the disc's radius. The Jacobian
   *  bound is a function of this and nothing else. */
  mobiusShift: number;
  /** How fast the slide's *direction* turns, radians a second. The magnitude
   *  never moves, so the picture circulates endlessly instead of arriving
   *  somewhere: a circuit at the default takes about three and a half minutes,
   *  which is where §6 asks a standing schedule to sit. */
  mobiusRate: number;

  // --- Geometric ------------------------------------------------------------
  /**
   * The view backing up until several mirrored copies of the frame fit across
   * the screen, 0..1. 0 is one frame and the identity.
   *
   * The one map in `distort()` that runs *before* everything else rather than
   * after it, and that placement is the whole of what it is for. Every effect
   * below is then a function of pane-local coordinates, so each pane carries a
   * complete copy of whatever the frame is doing — its own kaleidoscope, its own
   * tunnel — where a mirror-tile placed at the end (`tile`) folds the frame once
   * and repeats what is *inside* one wedge of it.
   *
   * Safe there, despite the ordering note in that function warning that anything
   * ahead of the folds tears their seams: what tears a seam is a map that breaks
   * the fold's angular periodicity, and this is a mirrored similarity. The fold
   * is redrawn intact in every cell.
   */
  pane: number;
  /** Copies of the frame across the screen at full pull-back. Only read when
   *  the pull-back is up, and whole numbers only — see the note in the shader
   *  about where the cells land. */
  paneGrid: number;
  /**
   * How much of the pull-back is spent breathing rather than standing, 0..1.
   *
   * The mode's principal motion: at 1 the view opens from a single frame all
   * the way out to the grid and closes again, which is a zoom nothing else in
   * the post chain can make — the frame is not enlarged, it is *joined* by its
   * own reflections.
   */
  paneBreathe: number;
  /**
   * How fast that breath cycles, cycles per clock second. Integrated into
   * `VizFrame.phases` like every other rate here, so it can be slowed or stopped
   * without the view jumping to a new opening.
   */
  paneRate: number;
  /** Radial mirror symmetry, blended in. 0 disables the fold. */
  kaleido: number;
  /** Wedges the frame folds into. Only read when `kaleido` > 0. */
  kaleidoSegments: number;
  /**
   * How fast the fold turns, radians per clock second. Signed: negative turns
   * the tube back the other way. A *rate* rather than an angle because the
   * director integrates it into `VizFrame.kaleidoPhase` — which is what lets
   * the rate be changed, or reversed, without the frame jumping.
   */
  kaleidoSpin: number;
  /** Mirror-tiled repetition. Doubles as its own blend: 0 is one copy. */
  tile: number;
  /**
   * Iterated fold-rotate-scale (a KIFS). Where `kaleido` mirrors the frame once
   * about the centre and leaves a rosette, this repeats the mirror at four
   * scales and leaves a self-similar one — the same operation, compounded.
   */
  fold: number;
  /** Zoom per iteration. Above 1 pulls fine structure outward into view. */
  foldScale: number;
  /** Translation applied between iterations — the shape knob. Small changes
   *  here reorganise the whole figure, which is why the cycler redraws it per
   *  pulse rather than sweeping it. */
  foldOffsetX: number;
  foldOffsetY: number;
  /** Rotation between iterations, radians per clock second. Signed; integrated
   *  into `VizFrame.phases`, so the structure reorganises continuously rather
   *  than merely spinning. */
  foldSpin: number;
  /**
   * Hexagonal wallpaper fold (p6m). The first symmetry here that is not centred
   * on the viewer: it reads as a mirrored plane extending past the frame rather
   * than as a mandala pinned to the middle.
   */
  lattice: number;
  /** How many cells span the frame. */
  latticeScale: number;

  /**
   * The quadratic Julia set, textured by orbit trap.
   *
   * The only genuine fractal in this file. `fold` and `lattice` are finite
   * symmetries — four folds and one cell, both exhausted at the scale the loop
   * stops at — where this is an escape-time set whose boundary has structure at
   * every scale there is, and whose detail is bounded only by float precision
   * and the iteration count.
   *
   * What makes it a picture rather than a plot is the *orbit trap*: each pixel's
   * orbit is followed and the frame is sampled where that orbit came closest to
   * a fixed circle. So the filaments are not coloured by an escape count — they
   * are made of the comic, and two points on the same filament show the same
   * panel because their orbits pass through the same place.
   *
   * Placed last among the geometric maps for a reason the others do not have:
   * it is not a symmetry and it is not invertible, so a fold applied after it
   * would mirror a lookup rather than a picture. After the folds, the set
   * *inherits* whatever symmetry they left.
   */
  julia: number;
  /** How much of the complex plane the frame spans. Low is a magnification of
   *  the set's centre, high pulls the whole figure into view. */
  juliaZoom: number;
  /**
   * Which set, along the one axis that keeps every member of the family well
   * behaved: the seed is `c = mu/2 - mu^2/4` with `|mu|` set from here, which
   * is exactly the parametrisation of the main cardioid of the Mandelbrot set.
   * So 0 is a fat, round, connected set with a large flat interior, and 1 is
   * the cardioid's own boundary — filigree with no interior at all.
   */
  juliaShape: number;
  /**
   * How fast the seed walks around that cardioid, radians per clock second.
   * Signed; integrated into `VizFrame.phases` like every other rate here.
   *
   * This is the mode's whole motion, and it is a motion no other effect in this
   * file can make: the figure is not being turned or zoomed, it is being
   * continuously *replaced* by the next set along a one-parameter family, each
   * one a legitimate Julia set and each one a slightly different shape.
   */
  juliaSpin: number;
  /** Radius of the trap circle, in the same units as the orbit. 0 traps on the
   *  origin, which reads as a spray of points; opened out, the trap is a ring
   *  and the frame is drawn along the filaments instead. */
  juliaTrap: number;
  /** How much of the frame the trap coordinate spans. Small keeps each filament
   *  to one region of the page; large runs the whole page through it. */
  juliaSpread: number;
  /**
   * Flight into the set, in e-folds of magnification per clock second. Signed.
   *
   * Endless, and endless without accumulating: the frame is centred on the
   * repelling fixed point, where the set is exactly invariant under the inverse
   * map, so the picture after one multiplication by the multiplier is the
   * picture it started from. The phase wraps there with nothing to see, which is
   * why this can fly for an hour inside a single octave of the plane instead of
   * running out of float in a couple of minutes. Integrated into
   * `VizFrame.phases`, like every other rate here.
   */
  juliaFlight: number;
  /**
   * A floor under how far the page may be enlarged, as a fraction of the frame
   * added straight to the trap coordinate.
   *
   * Zero is the pure orbit trap, which has no such floor: wherever orbits
   * converge, neighbouring pixels land on the same trap point and one texel of
   * comic is stretched across the region — the soft grey blob that no amount of
   * filtering can sharpen, because the map really did throw the detail away. A
   * third bounds the enlargement at three times, and costs the figure nothing
   * that is not already flat.
   */
  juliaAnchor: number;
  /**
   * How strongly the page drives the figure, 0..1.
   *
   * The difference between a fractal with comics painted on it and a fractal
   * made of them. The frame is read at two scales and the structure between them
   * — a face, a balloon, a panel border, with flat brightness divided out — moves
   * where the trap sits and which contour carries which crop. So a panel
   * changing moves the drawn edges rather than just repainting them.
   *
   * Both of those are *sampling* choices, and that is a hard constraint rather
   * than an implementation detail. Driving the seed from here is the obvious
   * alternative and it cannot be done: the flight is a descent onto one map's
   * fixed point, so a pixel given its own map descends onto a fixed point that
   * is not there, and the wrap it relies on stops landing on itself. Measured at
   * the seam, that cost half a frame of displacement every turn.
   */
  juliaBind: number;
  /**
   * How strongly the escape time itself picks the crop, 0..1.
   *
   * The difference between flying into the set and watching it be enlarged.
   * Where the trap alone leaves whole regions an affine function of the pixel —
   * which can only ever *scale* under a flight — this reads a different part of
   * the page in every contour of the escape time, and those contours wrap the
   * set at every scale. Under the flight they sweep outward and are replaced
   * from the centre, which is the motion a zoom on its own does not have.
   *
   * Free of the wrap by construction: one cycle of the flight is one preimage,
   * which adds exactly one step to every orbit, so a crop chosen with period one
   * in the depth comes back to itself.
   */
  juliaDepth: number;
  /**
   * Shape of the trap set: 0 traps on a circle, 1 on a square, and the values
   * between interpolate the two norms.
   *
   * The one parameter here that decides whether the picture reads as a fractal
   * or as a fluid. The dynamics are the same either way — what changes is the
   * curve the page is picked up along, and a circle draws every filament as an
   * arc. Against the Chebyshev norm the same orbits trap on straight sides
   * meeting at corners, which is the geometry the eye files under fractal rather
   * than under liquid.
   */
  juliaEdge: number;
  /**
   * Size of the facets the page is carried in, 0..1. 0 is no facets at all.
   *
   * What this fixes is not sharpness — the fetch was always reading the page
   * sharp — but *legibility*, which is a property of a region rather than of a
   * pixel. The trap and the depth band move the crop by around half a texel per
   * pixel, so across the two hundred pixels a face occupies they have rewritten
   * the crop by a tenth of the page: further than the anchor moves in the same
   * span. Every pixel is a true sample of the panel and no feature of the panel
   * survives. Slowing the displacement enough to fix that would slow it below
   * what can be seen at all.
   *
   * So it is flattened instead. The displacement is put through a staircase with
   * rounded risers, which holds it constant across each tread and spends the
   * whole of its excursion in the joins — inside one facet the map is exactly
   * the anchor, an affine crop of the page at its own scale, and between facets
   * the figure travels as far through the page as it ever did. The facets are
   * level sets of the trap and the escape time, so they are fractal, and their
   * joins are the filaments.
   *
   * Low is a fine mosaic, high is a few large plates. The cost of high is that
   * fewer crops are on screen at once; the cost of low is the original problem
   * coming back, one facet at a time.
   */
  juliaFacet: number;
  /**
   * Share of the frame cut out as plain windows onto the page, 0..1. Does
   * nothing without facets, whose quantum is what sets a plate's size.
   *
   * The facets make the figure's own sampling legible and it is still not
   * enough, because what the figure hands the eye is a doubled crop inside a
   * wedge of a six-fold mirror under a feedback trail — an ornament made out of
   * a comic. This is the admission that some of the frame has to stop being the
   * figure. Inside a plate the coordinate is the frame's own: no fold, no trap,
   * no anchor, no flight. The panel, where it is, at the size it is.
   *
   * Every plate carries the same coordinate, so they are not a scatter of crops
   * but one image seen through a stencil the fractal cut — which is what lets
   * the eye put it back together, and the whole reason the plates are worth the
   * frame they cost. Raised too far they stop being windows in a figure and
   * become a figure in a window.
   */
  juliaPlate: number;
  /**
   * Wedges the plates' view is mirrored into: 0 leaves it the plain frame, and
   * from there it steps three, four, five, six.
   *
   * Undistorted was the plates' whole worth and it also meant *still* — the one
   * part of a mode about travel that never moved, which against a frame flying
   * into itself stops reading as a window and starts reading as the picture the
   * fractal is drawn on. A fold is motion that does not go anywhere: mirrored
   * into a few wedges and turned slowly, the page sweeps through itself forever
   * without arriving from anywhere or leaving for anywhere.
   *
   * Coarse or not at all. A quarter of the plane is still a piece of comic with
   * room for a face in it; a dozen wedges is the same ornament the figure
   * already is, in the one part of the frame whose job is to say what the
   * ornament is *of*.
   *
   * The turn is authored rather than exposed, and centred on the flight's
   * vanishing point rather than the frame's — so the background swings about
   * the point the fractal is descending onto, which is one motion seen twice
   * rather than two competing.
   */
  juliaPlateFold: number;
  /**
   * How much of the page is carried in the set's own cells rather than by the
   * displacement, 0..1.
   *
   * Everything else here starts from the frame and moves it, which puts the
   * panel behind the fractal: in pieces the fractal chose, but at the frame's
   * scale, so the figure is ornament over a photograph however well it is
   * sampled. This starts from the set instead. Escape time and the argument of
   * the orbit at its exit are a grid whose lines are the set's own
   * equipotentials and external rays, and the page is laid straight into its
   * cells, one whole panel to a cell.
   *
   * The ladder comes free with the dynamics: every escape contour doubles the
   * winding, so each band inward holds twice as many cells at half the size,
   * carrying the same panel again smaller. Big legible pieces where the contours
   * are wide, subdividing without limit as the flight approaches the boundary —
   * intricacy made of panel rather than laid over it.
   *
   * Bounded from below by legibility rather than by taste: cells under about a
   * tenth of the frame are handed back to the displacement, because a whole
   * panel dealt into forty pixels is not a small panel, it is a smudge with a
   * panel's colours, and a frame of those is the texture this was meant to
   * replace.
   */
  juliaChunk: number;
  /**
   * How many copies of the page go round one winding of the set — two at the
   * bottom of the range, eight at the top. The bands down follow from it: the
   * map to the set's coordinates is conformal, so the ratio between the two is
   * what decides whether a copy arrives in the frame's aspect or stretched, and
   * only one of them is left free.
   *
   * Low, as everywhere else in this engine that decides a panel scale. This is
   * the count at the *widest* contours in the frame and every band inward
   * doubles it, so a setting that looks reasonable standing still is a mosaic
   * two contours later. A few large pieces is what leaves the subdivision
   * somewhere to go.
   */
  juliaChunkGrid: number;
  /**
   * How far the flight's vanishing point drifts from the middle of the frame,
   * in half-frames.
   *
   * The flight is a descent onto one fixed point, and with the frame pinned to
   * it the picture has one still place forever — everything on screen streams
   * out of the same spot, and a mode whose whole motion is travel reads as a
   * tunnel with a fixed mouth. Drifting the frame across the point instead
   * leaves the descent alone and moves only where on screen it is happening,
   * so the still place wanders and the material being magnified is not the same
   * material for the whole run. Under a kaleidoscope it wanders in every wedge
   * at once, which is several focuses rather than one.
   *
   * Bounded well under a frame. The two correction terms that hide the flight's
   * wrap are a series about the fixed point, and every half-frame of drift is
   * another half-frame of radius for that series to be wrong over.
   */
  juliaDrift: number;

  /**
   * The page dealt out: the frame cut into panels, each of which then moves as
   * a *rigid body* — translated and turned, never scaled or sheared.
   *
   * The other way to survive violent distortion. Conformality (see `mobius`)
   * keeps every neighbourhood looking like itself while the whole plane bends;
   * rigidity gives that up globally and buys something stronger locally — the
   * Jacobian inside a cell is exactly 1, so the art in it is the page at native
   * size, pixel for pixel, no matter how far the composition has been thrown.
   * There is nothing to measure and no ceiling to find: this is the one map in
   * the chain that cannot cost the drawing anything at all.
   *
   * The partition is a binary split of the frame rather than a grid, which is
   * both cheaper to irregularise and the right shape for the subject: what a
   * comic page already is, is a handful of rectangles of unequal size. A few
   * large ones, never a field of small — the depth tops out at sixteen and the
   * cycler mostly draws four or eight.
   *
   * Cells sample from outside their own bounds, so the frame is always fully
   * covered: this cuts the picture up without ever leaving a gap in it.
   */
  deck: number;
  /** Splits of the partition. 2 is four panels, 4 is sixteen. Integral and
   *  discontinuous, so it may only change while the amount is near zero — which
   *  a pulse guarantees by starting there. */
  deckDepth: number;
  /** How far a panel travels at full amount, in fractions of the frame. */
  deckSpread: number;
  /** How far a panel may turn at full amount, radians. Small: a rectangle of
   *  page turning more than a few degrees stops reading as a panel that has
   *  slipped and starts reading as one that has fallen over. */
  deckTurn: number;
  /** Redraws the layout. Every value is a different arrangement of unequal
   *  rectangles, and it is drawn fresh per pulse so no two deals are alike. */
  deckSeed: number;

  // --- Undulating -----------------------------------------------------------
  /** Sinusoidal domain warp — the liquid one. */
  warp: number;
  /** Spatial frequency of the warp; low is a swell, high is a boil. */
  warpScale: number;
  warpSpeed: number;
  /** Concentric standing waves out from the centre. */
  ripple: number;
  rippleFreq: number;

  /**
   * The same rings, from anywhere but the centre — and from several places at
   * once.
   *
   * `ripple` is one wave train centred on the viewer, which is the whole of what
   * is wrong with it: a frame rippling from the middle out is a frame with a
   * middle, and after a few seconds the eye has found it and the effect has
   * nothing further to say. This is the same arithmetic with the centre taken
   * away — up to four sources at their own places, each with its own spacing,
   * its own heading and its own reach, so the interference between them is the
   * subject rather than the rings themselves.
   *
   * Everything about the arrangement is hashed out of `pondSeed` rather than
   * carried in a uniform per source, on the deck's reasoning: a whole layout
   * from one number, redrawn per pulse and never twice alike.
   *
   * The two are kept as separate effects, not one with a mode flag, because
   * they read as different events — the centred one is the frame breathing, and
   * this is something happening *in* it — and because a preset that authored the
   * plain ripple should keep getting the plain ripple.
   */
  pond: number;
  /** Ring spacing, cycles per stage unit, before each source's own variation. */
  pondFreq: number;
  /** How many sources are running, 1 to POND_MAX. Integral, so like `deckDepth`
   *  it may only change while the amount is near zero. */
  pondSources: number;
  /** How far one source's rings carry, in stage units — the frame's half-height
   *  is 1/2 and its corner is near 9/10. This is what makes the effect local:
   *  at the low end each source is a pool a few inches across, and only near the
   *  top does any one of them reach the whole frame. */
  pondReach: number;
  /**
   * Standing rings against travelling drops.
   *
   * At 0 each source is a steady pool: rings out to `pondReach` and nothing
   * past it. At 1 the source instead fires a packet that is born at its centre,
   * expands to the edge of its reach and dies there, over and over and out of
   * step with its neighbours — rain on water, which is the reading the whole
   * effect is named for. In between the pool has a swell moving through it.
   */
  pondBurst: number;
  /** How far the push is turned off radial, 0 to a right angle. At 0 the rings
   *  move the picture in and out along their own radius; at 1 they drag it
   *  around them, and a pond of that is four slow whirlpools. */
  pondSwirl: number;
  /** Travel of the rings, cycles per second. Integrated into `VizPhases.pond`
   *  rather than evaluated, because a pulse deeper than the incumbent may
   *  install its own rate mid-flight and a jump in phase is a jump in the
   *  picture. */
  pondRate: number;
  /** Redraws the arrangement: every value is a different set of places,
   *  spacings, headings and lifetimes. Integral in effect — it is only ever
   *  read through a hash — so it moves only while the amount is near zero. */
  pondSeed: number;
  /** Radius-dependent rotation, i.e. a spiral shear. Signed. */
  twist: number;
  /** Lens: positive magnifies the centre, negative pinches it. */
  bulge: number;
  /**
   * Refraction through a five-fold quasiperiodic lattice. Aperiodic by
   * construction — it cannot settle into a loop the way the sine warp
   * eventually does, which is the whole reason it is here.
   */
  quasi: number;
  quasiFreq: number;
  /** Domain-warped fBm: the turbulent, marbling relative of `warp`. The most
   *  expensive effect in the chain — twelve noise evaluations a pixel — so it
   *  is gated hard and never runs at rest. */
  turbulence: number;
  turbulenceScale: number;
  turbulenceSpeed: number;

  /**
   * The picture melting under its own weight: every pixel is displaced along one
   * heading by the *tone* of the page at that point, so light regions run one
   * way and dark regions the other and the frame shears into taffy.
   *
   * The only displacement in this chain whose field is the comic itself. Every
   * other one here — the sines, the lattice, the fBm, and even the two
   * simulations, which are seeded from the frame but then run on their own — is
   * a figure the frame is bent *through*; this one is a figure the frame is
   * bent *by*, so changing the panel changes the deformation rather than merely
   * repainting it. That is the property that keeps a run from reading as a
   * filter over a slideshow.
   *
   * Read from a coarse mip rather than the frame, and that is what makes it
   * legible instead of a shredder: at level three or four the field is the
   * page's composition — the big shapes a panel is laid out in — so
   * neighbouring pixels are displaced by nearly the same amount and the local
   * scale stays near 1. A drip driven by the linework would move adjacent
   * pixels by unrelated distances, which is the sampling Jacobian blowing up
   * and the panel becoming mush.
   *
   * Signed about mid-grey, so the mean displacement over a frame is zero: the
   * picture distends without the whole of it sliding off in one direction.
   */
  melt: number;
  /** Mip level the tone is read at — the grain of the flow. Low is the drawing
   *  and gives a fine, local churn; high is the page's overall composition and
   *  gives a few great slow tongues. It does not trade legibility against
   *  either: the reach scales with the level, so both ends move the picture by
   *  the same fraction of whatever they are reading. Fractional and blended, so
   *  it can be drifted without stepping between levels. */
  meltLevel: number;
  /** Heading the melt runs along, radians. Down the frame is the one everybody
   *  means by melting, but the same map across it is a current and up it is the
   *  page being drawn off the top. */
  meltAngle: number;

  // --- Fields ---------------------------------------------------------------
  // The two displacements that are not a formula but a *simulation*, read out of
  // a buffer the backend advanced before the frame. Both are therefore slow by
  // construction rather than by tuning — a field carries its own history, so
  // there is no rate here to set too high — which is what §6 asks for and what
  // no closed-form warp above can offer.
  /**
   * Displacement along an advected flow field, driven from the composition's own
   * drift heading. The frame smears like ink in water *along the current the
   * layers are already moving on*, so the fluid motion and the layer motion are
   * one schedule rather than two.
   */
  flow: number;
  /** Spatial scale of the structure injected into that field. */
  flowScale: number;
  /** How much of the field survives each frame, 0..1. High is a long, coherent
   *  smear; low is a field that restates itself and reads as a boil. */
  flowDecay: number;
  /**
   * Displacement along the gradient of a Gray–Scott reaction–diffusion field
   * seeded from the frame's own luminance edges. Its natural timescale is tens
   * of seconds, which makes it the best pacing match in the engine: the slowness
   * is intrinsic to the chemistry rather than dialled in.
   */
  react: number;
  /** Gray–Scott feed rate. With `reactKill`, this is the entire shape knob —
   *  the difference between spots, stripes and a spreading front. */
  reactFeed: number;
  /** Gray–Scott kill rate. Narrow window: outside it the reaction either dies
   *  out or floods, and both are a still frame. */
  reactKill: number;
  /** Cell size of the simulation, in field texels per pattern feature. Larger
   *  is a coarser, slower pattern. */
  reactScale: number;

  // --- Time ------------------------------------------------------------------
  /**
   * Slit-scan: the frame stops being an image and becomes a solid of time. Each
   * pixel is read from a different frame of a ring of recent history, so the
   * picture is a *cut through* the run rather than a moment of it.
   *
   * Identity at zero because the nearest slice is the previous frame, and the
   * slices blend rather than step, so ramping in is a shear of the picture into
   * depth instead of a stack of visible bands arriving.
   */
  slit: number;
  /** What chooses the slice: 0 is the vertical axis (the classic slit-scan),
   *  1 is radius from centre — a literal tunnel through time. */
  slitAxis: number;
  /** Blends the geometric choice above toward luminance, so the frame melts at
   *  different rates by brightness rather than by position. */
  slitLuma: number;
  /** How far back the far end of the ramp reaches, as a fraction of the whole
   *  ring. Low is a shear, high is seconds of the run in one frame. */
  slitDepth: number;

  /**
   * The colour plates read at different *moments* — the frame's own motion
   * leaves a warm trail behind it and a cool one ahead, or the reverse.
   *
   * Nothing here moves, tiles, folds or tones the picture: where the frame is
   * still, all three plates read the same instant and the panel is exactly the
   * panel, down to the pixel. All of the colour is manufactured by movement, so
   * this is the one effect in the pool whose strength is decided entirely by the
   * composition rather than by its own amount — a slow dissolve barely fringes,
   * and a page swinging through a fold burns.
   *
   * Which is why it belongs in a pool otherwise full of maps: it is the only
   * entry that can run deep while leaving every line where it was drawn.
   *
   * Compounds, like the slit-scan and for the same reason: the ring is fed from
   * the *finished* frame, so the red plate of the moment this reads was itself
   * taken from further back still. The series is geometric in the amount, which
   * at a middling depth makes the colour reach two or three times further into
   * the run than `wakeSpread` names — so the spread is drawn low and the effect
   * is deeper than the number suggests.
   */
  wake: number;
  /** How far back the lagging plate reads, as a fraction of the ring — the same
   *  axis `slitDepth` walks. Small is a fringe, large is two seconds of the run
   *  in three colours at once. */
  wakeSpread: number;
  /** Which plate lags furthest: 0 is red — the trail behind movement is warm and
   *  the edge ahead of it cool — and 1 is blue, the same thing reversed. Blended,
   *  and the middle is its own reading rather than a null: both plates lag
   *  together there, so the trail is magenta and the leading edge green. */
  wakeLead: number;

  // --- Optics ---------------------------------------------------------------
  /**
   * Prismatic dispersion: the three channels are sampled at different
   * *refraction* strengths, so colour fans out where the geometry bends and
   * stays clean where it is flat.
   *
   * Deliberately scales only the smooth displacements — bulge, twist, ripple,
   * quasi, warp, turbulence — and none of the folds. A fold split per channel
   * would fringe its seams rather than its content, which reads as a broken
   * mirror instead of as glass. So this does nothing on its own: it needs
   * something bending the frame to disperse.
   */
  disperse: number;
  /**
   * The key plate held while the colour plates go.
   *
   * The frame is split by spatial frequency — which in a comic is very nearly
   * the split between the drawing and the fills — and the two halves are read
   * at *different points along the same map*. The masses are taken from where
   * the distortion actually sends them; the drawing is taken from a coordinate
   * a fraction of the way back toward the identity. So the composition can be
   * folded, spiralled or liquefied as far as the chain will go while the ink
   * stays near its own scale and its own place, and the frame still parses as a
   * page.
   *
   * This is not an effect. It is a *modifier*, like dispersion, and like
   * dispersion it does nothing whatever on its own: at rest the two coordinates
   * are the same point and the correction below is exactly zero. What it is for
   * is raising the ceiling on everything else — every map in the chain
   * currently stops where it stops because past that point the linework shreds,
   * and this moves that wall rather than adding a look of its own.
   *
   * How far it moves it is exact rather than a matter of taste. The drawing is
   * read at `mix(sent, identity, keyplate)`, whose Jacobian is `I + (1 - k)·J`
   * where `J` is the map's own — so the local scale deviation the linework
   * suffers is scaled by `1 - k`, and a hold of 0.6 lets a map be pushed two and
   * a half times as far for the same legibility. That is the whole claim, and it
   * is arithmetic rather than a measurement, which is why this one has no bench
   * of its own the way `melt` does.
   *
   * Two consequences worth knowing. The drawing and the masses are no longer
   * registered with each other, which at small distortions reads as a press out
   * of register and at large ones as the page being pulled away from its own
   * outlines — both wanted, and the second is the whole point. And a symmetry
   * fold running underneath ends up in the *colour* only: the rosette is in the
   * masses, the drawing over it is the plain page.
   */
  keyplate: number;
  /** Where the split falls, as a mip level. Low keeps only the finest linework
   *  in the held half and sends everything else with the map; high holds most
   *  of the drawing back and leaves the map little more than a colour field. */
  keyplateLevel: number;
  /**
   * Relief: the page lit as though its tone were height, with the light slowly
   * orbiting.
   *
   * The drawing becomes terrain. Where a panel goes from dark to light the
   * surface has a slope, and a slope facing the light brightens while one facing
   * away falls into shadow — so a figure's outline gains an edge, a balloon
   * lifts off the page, and the whole thing turns under the light without a
   * single sample moving.
   *
   * Shading only, and that is the distinction from `melt`, which reads the same
   * field and *displaces* by it. Nothing here moves a pixel, so it cannot cost
   * legibility at any depth — it is the third member of a lighting family with
   * `caustics` and `neon`, and like both of those it is at its best over a map
   * that is bending the frame underneath it.
   *
   * Centred on the flat surface's own response, so an unsloped region comes back
   * exactly as it was and the frame's total light is unchanged: slopes are
   * symmetric in any real page, so what one side of an edge gains the other
   * loses. The same guarantee the bloom and the sheen make — and measured over
   * real pages at every grain the cycler draws, the mean gain lands at 0.97 to
   * 0.98 rather than exactly 1, the two percent being the low clamp biting on a
   * fraction of a percent of pixels. It errs dark, which is the safe direction
   * beside a trail that keeps its maximum.
   */
  relief: number;
  /** Mip level the height is read from — the grain of the terrain. Slopes are
   *  measured across one texel of whatever level this names, so the apparent
   *  steepness does not change with it: low is fine crumpled foil, high is a few
   *  broad hills. */
  reliefLevel: number;
  /** How fast the light orbits, radians a second. A circuit at the default takes
   *  about two minutes. */
  reliefRate: number;
  /** Directional blur along the radius. Streaks the frame under motion. */
  blur: number;
  /** Which way it streaks: 0 is radial (zoom), 1 is tangential (spin). */
  blurSpin: number;
  /**
   * Highlight spread, read out of a thresholded and blurred copy of the scene.
   *
   * Energy-normalised, which for this engine is not a refinement but the
   * condition of it existing at all: the feedback path accumulates with `max()`,
   * so anything that adds light to a bright frame re-opens the washout `bd1d4c5`
   * closed. The highlight is therefore *debited* exactly what the spread around
   * it is credited — a blur preserves its input's mean, so the two cancel and
   * the frame's total light is unchanged. A blooming highlight here gets dimmer
   * as it grows, which is also what a real lens does.
   */
  bloom: number;
  /** Tone above which a pixel is treated as a highlight and starts to spread. */
  bloomThreshold: number;
  /** Radius of the spread, in fractions of the frame's short edge. */
  bloomRadius: number;

  /**
   * Caustics: the page seen through moving water, with the light gathered into
   * a drifting net of ridges.
   *
   * Purely multiplicative and never above unity — the net *shadows* the frame
   * between its ridges rather than brightening them — which is what lets it run
   * at any depth beside a `max()` feedback path without re-opening the washout.
   * The bright network a viewer sees is the un-shadowed frame, and the effect
   * has therefore taken light away rather than added any.
   *
   * Carried in scene coordinates rather than screen ones, so the net is
   * refracted by whatever is bending the frame along with the picture under it.
   * Screen space would be a light rig in front of the glass; this is light in
   * the same water as the page.
   */
  caustics: number;
  /** Cells of the net across the frame. Low is a few slow ridges over the whole
   *  page, high is a fine mesh that reads as texture rather than as light. */
  causticsScale: number;
  /** How fast the two layers of the net slide across each other. The ridges are
   *  an interference of the two, so what a viewer sees moves faster than this
   *  and the number is lower than it looks. */
  causticsSpeed: number;

  // --- Print ----------------------------------------------------------------
  // On-theme, and mostly one step from `halftone()`, which already screens CMY
  // at the classic print angles. These are the frame going *wrong at the press*
  // rather than going wrong in a shader, and they are the calmest additions in
  // the chain: a plate that has drifted a hundredth of a frame off register is
  // as loud as misregistration ever gets, and it cannot flash at all.
  /**
   * Plate misregistration. Each of C, M, Y and K is sampled at its own slowly
   * drifting offset before the inks recombine — a misfed press.
   *
   * The C, M and Y offsets are the existing per-channel split, because cyan
   * coverage *is* one minus red. K is the extra: the grey component is lifted out
   * of the three colour plates and printed from its own sample, which is what
   * makes the effect visible on black line art rather than only in the colour.
   */
  misreg: number;
  /** Furthest a plate drifts off register, in fractions of the frame. */
  misregSpread: number;
  /**
   * Moiré. Two dot screens a few degrees apart per plate instead of one: the
   * interference is enormous slow rosettes that swim as the angle between them
   * drifts, which is emergent structure out of two static things at the cost of
   * three extra `screenDot` calls. Only read when `halftone` is up.
   */
  moire: number;
  /** Half-angle between the two screens, radians at full amount. Small: the
   *  rosettes are largest when the screens nearly agree, and past a few degrees
   *  the interference is finer than the dots and reads as noise. */
  moireSpread: number;
  /**
   * Living Ben-Day: the dot screen's cell coordinates follow the distorted
   * frame rather than sitting on a grid pinned to the glass, so the dots flow
   * with whatever is bending the picture instead of the picture sliding under a
   * static screen.
   */
  benday: number;
  /**
   * Kirby Krackle. Highlights are thresholded and filled with the cells of a
   * worley lattice, leaving black blobs with bright rims in the hot areas —
   * cosmic energy fields, straight out of the source material.
   */
  krackle: number;
  /** Cells across the frame. */
  krackleScale: number;
  /** Tone above which the blobs start to appear. */
  krackleThreshold: number;
  /**
   * Ink bleed: darks dilated slightly, the way ink spreads into absorbent stock.
   * Grounds the wilder effects — the frame reads as print going strange rather
   * than as a shader demo — which is why it is worth four extra taps.
   */
  bleed: number;
  /** Dilation radius, in pixels of the render target. */
  bleedRadius: number;
  /** Newsprint stock: stretched fibre in two directions, and the cream cast of
   *  paper that was never white. Static, so it can carry any amount. */
  paper: number;

  /**
   * Contours: iso-luminance lines drawn across the frame, the page as a
   * topographic map.
   *
   * Unlike `neon`, which lights edges that are already drawn, this *invents*
   * linework — a smooth sky becomes a set of nested rings, a figure's modelling
   * becomes the contours of a landform. That makes it the rare effect which adds
   * structure a viewer can follow rather than taking some away, and it is why it
   * sits well over the wildest maps in the pool: whatever the geometry has done,
   * the contours describe the result.
   *
   * Strictly darkening — the lines are ink laid on the page — so there is no
   * washout argument to make, and it reads as a printing technique rather than
   * as a filter, which is the register the rest of the print family is in.
   *
   * Placed before the posterise rather than after it. Both are keyed to tone, so
   * run together the lines fall on the quantiser's own steps and the pair reads
   * as one deliberate treatment; the other order would measure the tone of an
   * already-quantised frame, whose slope is zero inside a band and a cliff
   * between two.
   */
  contour: number;
  /** How many bands the tonal range is cut into. Low is a few broad rings, high
   *  is dense hatching. */
  contourBands: number;

  // --- Surreal --------------------------------------------------------------
  /**
   * The drawing's own linework, lit: edges in the frame are found and given
   * emission, with the hue turning around the direction each edge runs.
   *
   * The most literal answer in the engine to what the piece is *of*. Everything
   * else here treats the panel as a surface to bend, screen or tone; this reads
   * the ink back out of it and makes the ink the figure, so what glows is
   * whatever the artist drew — a face's outline, a speech balloon, a
   * skyline — and a panel change redraws the figure completely.
   *
   * Keyed on the dark side of each boundary, because a comic's edges are almost
   * all ink: weighting by the frame's own darkness picks the drawn line rather
   * than the accidental boundary between two bright fills, which is what keeps
   * this reading as a drawing lit up instead of as an edge-detect filter.
   *
   * It mixes toward the emission rather than adding it, and the emission's
   * luminance is held under what white paper already puts on screen, so the
   * trail path cannot be armed any brighter by this than it is by an ordinary
   * light panel.
   */
  neon: number;
  /** Where the hue ring starts, in turns. */
  neonHue: number;
  /** How far the hue travels with the edge's direction, in turns per half turn
   *  of the edge. At 0 the whole drawing glows one colour; at 1 an outline runs
   *  through the entire spectrum as it goes around a figure. */
  neonSpread: number;
  /** Radius the edge is measured over, in pixels. Small is the linework alone;
   *  large finds the boundaries between a panel's masses and glows those. */
  neonWidth: number;
  /**
   * Iridescence: a thin-film sheen keyed to the frame's own tone, so a smooth
   * gradient breaks into spectral bands the way oil does on water.
   *
   * Adds *chroma with no luminance*: the film's colour has its own brightness
   * divided out before it is applied, so every value in the picture survives
   * exactly — no edge moves, no line lightens, and the total light in the frame
   * is unchanged, which is the same guarantee the bloom had to make and for the
   * same reason.
   *
   * Windowed to the mid-tones, and that is the legibility clause: black ink and
   * white paper are left alone, so the drawing keeps the two values that carry
   * it and only the fills between them iridesce.
   */
  sheen: number;
  /** Spectral cycles across the tonal range. Two is a duotone rolling through
   *  the greys; seven is a slick with visible fringes. */
  sheenBands: number;
  /** How fast the bands crawl through the tones. Slow — the effect is a surface
   *  the light is moving on, not a colour cycle. */
  sheenDrift: number;

  /** Tone fold: highlights invert, mid-tones peak. */
  solarize: number;

  /**
   * The frame cut into concentric rings, each turned rigidly and all of them
   * periodically back in line. Nothing inside a ring is bent or scaled, so what
   * is on screen is always the panel at its own size. See `dials.ts`.
   */
  dials: number;
  /** Rings from the centre to the corner. Whole numbers. */
  dialsCount: number;
  /** Furthest any ring turns, radians. */
  dialsSwing: number;
  /** Radians of the shared phase per clock second. The panel is whole every
   *  pi of it. */
  dialsRate: number;

  /**
   * Stained glass: drifting cells with ink leading between them, each showing
   * the page slid by its own small offset. A translation and nothing else, for
   * the same reason as the dials.
   */
  glass: number;
  /** Panes down the height of the frame. */
  glassScale: number;
  /** Furthest a pane slides, in frame heights. */
  glassSpread: number;
  glassTint: number;
  /** Radians per clock second. Panes run out of step with each other, so some
   *  are always near register. */
  glassRate: number;

  /**
   * The page's ink repeated behind it in colour, receding to a point. Drawn only
   * where the page is light and under its own ink, so the drawing in front is
   * untouched.
   */
  echo: number;
  /** How much smaller the furthest copy is. */
  echoDepth: number;
  /** Turns of the colour wheel from the nearest copy to the furthest. */
  echoHues: number;
  /** Turns of the wheel per clock second. */
  echoRate: number;

  /**
   * The page woven from paper ribbons, over and under, each sliding along its
   * own length. A translation again, and a wave of it, so the cloth is always
   * mostly in register.
   */
  weave: number;
  /** Ribbons down the height of the frame. */
  weaveCount: number;
  /** Furthest a ribbon slides, in frame heights. */
  weaveSlide: number;
  weaveTint: number;
  /** Radians per clock second. */
  weaveRate: number;

  /**
   * The page on square tiles that a wave turns over, each with the same piece of
   * it dyed on the back. The amount is how many of them take part.
   */
  flip: number;
  /** Tiles down the height of the frame. */
  flipCount: number;
  flipTint: number;
  /** Half turns per clock second. */
  flipRate: number;

  /** Flat bands of colour following the drawing's shapes outward, in the light
   *  parts of the page only. */
  aura: number;
  /** Bands between black and white. */
  auraBands: number;
  /** How far from the ink they spread, in frame heights. */
  auraReach: number;
  /** Bands per clock second. */
  auraRate: number;

  /** The page as a grid of itself with an endless fall into the middle one. */
  mosaic: number;
  /** Tiles across and down. Even counts are taken as the odd one above. */
  mosaicCount: number;
  /** How far each copy takes the colours of the part of the page it stands for. */
  mosaicTint: number;
  /** Levels fallen per clock second. */
  mosaicRate: number;

  /**
   * The page as sheets of cut paper stacked by tone, ink nearest, seen from a
   * point that circles. With the eye at rest and no tint it is the page.
   */
  strata: number;
  /** Furthest the nearest and furthest sheets part, in frame heights. */
  strataDepth: number;
  /** Turns of the colour wheel from the front sheet to the back. */
  strataHues: number;
  strataTint: number;
  /** Radians per clock second. */
  strataRate: number;
}

/**
 * Accumulated angles and distances for every effect authored as a *rate*.
 *
 * Integrated per frame rather than evaluated as `rate * time` so that a rate
 * the drift or the cycler is moving — or reversing — bends the motion instead
 * of teleporting it. Derived, never authored: presets set the spins.
 */
export interface VizPhases {
  /** Where the pull-back's breath stands, in cycles. Whole values are a closed
   *  view, halves are the grid wide open. */
  pane: number;
  kaleido: number;
  /** Where the Möbius slide's direction points, radians. */
  mobius: number;
  /** Where the relief's light has orbited to, radians. */
  relief: number;
  /** The dials' shared phase and the glass panes', radians. */
  dials: number;
  glass: number;
  /** Turns of the colour wheel the ink echo has travelled, 0..1. */
  echo: number;
  /** The ribbons' wave and the eye circling the strata, radians. */
  weave: number;
  strata: number;
  /** Half turns the tiles have been through, 0..2. */
  flip: number;
  /** Bands the aura has travelled, wrapped against AURA_COLOURS. */
  aura: number;
  /** Levels the mosaic has fallen, 0..1. */
  mosaic: number;
  /** How far the pond's rings have travelled, in cycles. Wrapped against
   *  POND_CYCLE — the sine takes whole cycles, and so does the packet age the
   *  burst reading is built on, so only a multiple of both may be discarded. */
  pond: number;
  droste: number;
  fold: number;
  tunnel: number;
  /** Where the Julia seed has walked to around the cardioid, radians. */
  julia: number;
  /** How far the flight into the set has travelled, in e-folds. Wrapped against
   *  the multiplier in the backend rather than here, because which value is a
   *  whole cycle depends on which set the walk is currently on. */
  juliaTravel: number;
  /** Where the flight's frame has drifted to across its own fixed point,
   *  radians of the slower of the two rates that carry it. */
  juliaDrift: number;
  /** Flight through the spatial formation, in its own units — depth down a
   *  tube, and nothing at all for a formation that does not repeat. */
  travel: number;
  /** Accumulated turn of that formation, radians. */
  orbit: number;
  /** Travel of the vertex displacement wave through the formation. */
  swell: number;
}

/**
 * The crossing between the two composition paths, while one is running.
 *
 * The paths are exclusive, so a change of path empties one and starts the other
 * from nothing — a cut, however smoothly every parameter around it is being
 * ramped. This is what the backend crosses that cut against: a still of the last
 * frame the outgoing path drew, dissolved out over the incoming one. See
 * `shaders/handover.ts` for why a still and not a live second render.
 *
 * Produced by the director, which is the only object that knows a path change is
 * coming — it holds the outgoing path for one extra frame so there is something
 * to take the still *of*.
 */
export interface VizHandover {
  /**
   * Take the still now: this frame is the last the outgoing path will draw, and
   * the swap happens on the next one. True for exactly one frame per crossing,
   * and `mix` is zero while it is.
   */
  capture: boolean;
  /** How much of the still is still over the frame, 1 → 0 across the crossing. */
  mix: number;
}

/** Everything a backend needs for one frame. */
export interface VizFrame {
  time: number;
  /** Real seconds this frame covers, clamped by the engine. What anything that
   *  advances once per draw is paced by, so it runs at one speed on every
   *  display. See `pacing.ts`. */
  dt: number;
  shards: DrawShard[];
  /**
   * The spatial scene, when one is running. Null is the flat path, and the two
   * are exclusive: a frame with a stage carries no shards, because the whole
   * composition is in the formation instead.
   *
   * The post chain does not care which it was. It reads a texture, so every
   * effect in it — the folds, the Droste, the feedback trail, the halftone —
   * lands on the 3D render exactly as it lands on the flat one.
   */
  stage: StageFrame | null;
  /** The crossing between the paths, or null — which is every frame of a run
   *  that is not changing path this second. */
  handover: VizHandover | null;
  post: PostParams;
  /** Integrals of the `*Spin` rates in `post`. Live reference, not a copy —
   *  a frame is consumed by its backend within the tick that produced it. */
  phases: VizPhases;
  /**
   * Which way the composition is currently moving, radians — the heading the
   * flow field is fed along.
   *
   * Derived rather than authored, like `phases`, and for the same reason it is
   * here rather than in `post`: it is read off the parameter drift's own heading
   * channel, which is the whole point. A flow field pushed on a schedule of its
   * own would be the second motion §6 rules out; pushed along the current the
   * layers are already drifting on, the smear and the composition agree.
   */
  flowAngle: number;
  /** 0..1 background wash under all shards. */
  background: [number, number, number];
}

export interface VizBackend {
  resize(width: number, height: number, dpr: number): void;
  /** Move the internal resolution without changing the surface's size. Only the
   *  WebGL path has one to move; the fallback positions elements. */
  setRenderScale?(scale: number): void;
  render(frame: VizFrame): void;
  /** True once the panel's texture is resident and drawable. */
  isReady(panelId: string): boolean;
  requestPanels(panels: Panel[]): void;
  dispose(): void;
}

const IDENTITY = (t: number) => t;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRect(a: Rect, b: Rect, t: number): Rect {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
  };
}

/** Opacity envelope at age `age` seconds into a shard's life. */
export function envelope(curve: Curve, age: number, lifetime: number): number {
  if (age <= 0 || age >= lifetime) return 0;
  // A shard whose fades exceed its lifetime becomes a triangle rather than
  // clipping abruptly at either end.
  const total = curve.fadeIn + curve.fadeOut;
  const scale = total > lifetime ? lifetime / total : 1;
  const fadeIn = curve.fadeIn * scale;
  const fadeOut = curve.fadeOut * scale;

  let a = 1;
  if (fadeIn > 0 && age < fadeIn) a = age / fadeIn;
  const remaining = lifetime - age;
  if (fadeOut > 0 && remaining < fadeOut) a = Math.min(a, remaining / fadeOut);
  // Smoothstep the ends so crossfades don't have a visible kink.
  return curve.peak * a * a * (3 - 2 * a);
}

/**
 * How much of a retired shard is left, 1 while it is still running its own
 * course. Multiplied into the envelope rather than replacing it, so a shard
 * retired while it was already fading only fades faster.
 */
function retirement(shard: Shard, time: number): number {
  if (shard.retiredAt === undefined) return 1;
  const span = shard.opacityCurve.fadeOut;
  if (span <= 0) return 0;
  const left = 1 - (time - shard.retiredAt) / span;
  return left <= 0 ? 0 : left >= 1 ? 1 : easeInOut(left);
}

/** When a shard is off the frame for good, an early retirement included. */
export function shardEnd(shard: Shard): number {
  const natural = shard.bornAt + shard.lifetime;
  if (shard.retiredAt === undefined) return natural;
  return Math.min(natural, shard.retiredAt + shard.opacityCurve.fadeOut);
}

/** `lead` is how far the music has carried the drift ahead of the clock. It
 *  moves where a shard is along its path and never when it comes and goes. */
export function resolveShard(shard: Shard, time: number, lead = 0): DrawShard {
  const age = time - shard.bornAt;
  const raw = Math.min(1, Math.max(0, (age + lead) / shard.lifetime));
  const t = (shard.ease ?? IDENTITY)(raw);

  return {
    panelId: shard.panelId,
    srcRect: lerpRect(shard.srcFrom, shard.srcTo, t),
    dstRect: lerpRect(shard.dstFrom, shard.dstTo, t),
    rotation: lerp(shard.rotFrom, shard.rotTo, t),
    blendMode: shard.blendMode,
    levels: shard.levels,
    tint: shard.tint,
    tintAmount: shard.tintAmount,
    opacity: envelope(shard.opacityCurve, age, shard.lifetime) * retirement(shard, time),
    feather: shard.mask === "hard" ? 0 : shard.feather,
  };
}

export function easeInOut(t: number): number {
  return t * t * (3 - 2 * t);
}
