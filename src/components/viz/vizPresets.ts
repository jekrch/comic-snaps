import { DEFAULT_CONFIG, cloneConfig, prefersReducedMotion } from "./vizConfig";
import type { VizConfig } from "./vizConfig";
import type { PostParams } from "./engine/types";

type PresetOverrides = Partial<Omit<VizConfig, "post" | "weights">> & {
  post?: Partial<PostParams>;
  weights?: Partial<VizConfig["weights"]>;
};

export interface VizPreset {
  id: string;
  name: string;
  /** One line, shown under the name in the launch modal. */
  blurb: string;
  overrides: PresetOverrides;
}

/**
 * Each preset is a region of the same parameter space, not a separate code
 * path — which is why they can be described as overrides and why a pasted
 * config can start from any of them.
 */
export const VIZ_PRESETS: VizPreset[] = [
  {
    id: "dissolve",
    name: "Dissolve",
    blurb: "Two slow layers, no feedback, no rotation, and reduced motion.",
    overrides: {
      layerCount: 2,
      layerLifetime: 44,
      crossfade: 0.5,
      zoomAmount: 1.06,
      panAmount: 0.04,
      rotateAmount: 0,
      layerOpacity: 0.75,
      beat: 4,
      post: {
        feedbackAmount: 0,
        chroma: 0,
      },
    },
  },
  {
    id: "zoink",
    name: "Zoink",
    blurb: "Everything cycles: fractal folds, tunnels, prismatic warp and solarised colour.",
    overrides: {
      layerCount: 1,
      layerLifetime: 20,
      crossfade: 0.45,
      zoomAmount: 1.35,
      rotateAmount: 0.08,
      // One page at a time, so this only counts while a new page crosses the old
      // one. Two light pages screened together pile up toward white, so the one
      // on top carries less than the default.
      layerOpacity: 0.72,
      tintAmount: 0.3,
      /*
       * The one preset that keeps the old freedom with colour, and the reason
       * `colorFidelity` is a knob rather than a constant.
       *
       * Everywhere else the guard is nearly closed, because a page's printed
       * palette is most of what there is to look at and a frame that is never
       * its own colour has nothing to depart from. This mode's blurb says
       * "solarised colour" and means it: the whole proposition is the pool
       * having its way with the page, so the hue is left most of its travel and
       * the complement tint is left whole.
       */
      colorFidelity: 0.2,
      psychedelia: 0.9,
      // Longer again, on the same reasoning as the last two times: the pool has
      // grown by half with the print and field groups, and several of the new
      // entries take the longest ramps in it. At the old spacing most onsets
      // would find every slot full and be dropped, which spends the variety
      // without showing any of it.
      cycleInterval: 16,
      collage: 1,
      post: {
        feedbackAmount: 0.42,
        chroma: 0.4,
        // Standing dispersion. It refracts what is already bending and does
        // nothing at all otherwise, so it costs nothing at rest and means every
        // warp the cycler brings in arrives through glass rather than needing a
        // pulse of its own to be worth looking at.
        disperse: 0.18,
        solarize: 0.12,
        vignette: 0.42,
      },
    },
  },
  /*
   * Temporarily withheld from the list. Kept whole, and in place, so they can be
   * put back by deleting these comment markers.
   *
  {
    id: "drift",
    name: "Drift",
    blurb: "Two full-bleed layers on long crossfades. Minimal processing.",
    overrides: {},
  },
  {
    id: "newsprint",
    name: "Newsprint",
    blurb: "Rotated CMY dot screen over a flattened palette.",
    overrides: {
      layerCount: 3,
      layerLifetime: 22,
      tintAmount: 0.1,
      post: {
        feedbackAmount: 0.12,
        halftone: 0.85,
        halftoneScale: 1.1,
        posterize: 0.55,
        chroma: 0.05,
        vignette: 0.28,
      },
    },
  },
  {
    id: "long-exposure",
    name: "Long Exposure",
    blurb: "Frame feedback dominates: layers smear into trails rather than cut.",
    overrides: {
      layerCount: 3,
      layerLifetime: 34,
      crossfade: 0.55,
      zoomAmount: 1.5,
      panAmount: 0.2,
      post: {
        feedbackAmount: 0.82,
        feedbackScale: 1.012,
        feedbackRotate: 0.002,
        chroma: 0.25,
        vignette: 0.45,
      },
    },
  },
  {
    id: "interference",
    name: "Interference",
    blurb: "Clashing pairs out of a mostly random draw, on subtractive blends with hue drift.",
    overrides: {
      layerCount: 5,
      layerLifetime: 18,
      crossfade: 0.35,
      rotateAmount: 0.09,
      tintAmount: 0.35,
      // Random-dominant like everything else; the tilt that is left over is what
      // still makes this the clash mode rather than the base weights.
      weights: { rhyme: 0.05, clash: 0.25, color: 0.1, random: 0.6 },
      post: {
        feedbackAmount: 0.35,
        chroma: 0.55,
        posterize: 0.2,
      },
    },
  },
  */
  {
    id: "kaleidoscope",
    name: "Kaleidoscope",
    blurb: "Panels folded into rotating radial symmetry, the fold count drifting.",
    overrides: {
      layerCount: 2,
      layerLifetime: 30,
      crossfade: 0.5,
      zoomAmount: 1.35,
      panAmount: 0.1,
      rotateAmount: 0.12,
      tintAmount: 0.3,
      psychedelia: 0.4,
      cycleInterval: 20,
      collage: 0.7,
      post: {
        kaleido: 0.88,
        kaleidoSegments: 6,
        feedbackAmount: 0.5,
        feedbackScale: 1.004,
        chroma: 0.3,
        posterize: 0.25,
        vignette: 0.4,
      },
    },
  },
  {
    id: "tumbler",
    name: "Tumbler",
    blurb: "The same fold, never twice the same: wedge count, tiling, spin and drift all wander.",
    overrides: {
      layerCount: 2,
      layerLifetime: 26,
      crossfade: 0.5,
      zoomAmount: 1.42,
      panAmount: 0.13,
      rotateAmount: 0.1,
      // Screen-blended layers folded on top of themselves pile up toward white
      // faster than an unfolded stack does — the fold is a copy.
      layerOpacity: 0.76,
      tintAmount: 0.32,
      // The drift is what carries this mode, so the cycler is turned down to
      // occasional punctuation rather than a second thing changing everything —
      // two schedules moving the frame at once is what reads as jerky.
      psychedelia: 0.22,
      cycleInterval: 26,
      collage: 0.6,
      wander: 0.85,
      wanderRate: 1,
      post: {
        kaleido: 0.9,
        kaleidoSegments: 6,
        feedbackAmount: 0.48,
        feedbackScale: 1.005,
        chroma: 0.3,
        posterize: 0.2,
        vignette: 0.42,
      },
    },
  },
  {
    id: "mirror-mask",
    name: "Mirror Mask",
    blurb: "Four broad wedges of comic, the view backing up into a grid of them and closing again.",
    overrides: {
      /*
       * The chunky fold, and the one mode here whose principal motion is neither
       * a spin nor a flight but the *view* moving: it opens out until the frame
       * is repeated in mirrored panes, holds there, and closes back onto a
       * single rosette.
       *
       * Everything below is budgeted under that one gesture, and against one
       * requirement it shares with nothing else in the file. The fold has to
       * stay chunky. Four wedges is a quarter of the plane apiece — a face, a
       * balloon, a whole panel border — and every knob that would put more
       * wedges in the frame, cut them smaller, or magnify what is inside them is
       * turned down or off, because a mirror this coarse is the only reason the
       * comic is still legible as comic once the panes have halved it.
       */
      // Two, and low for a flat preset. The panes are a mirror rather than a
      // composite — they repeat the frame, they do not add light to it — so what
      // decides whether a crop survives being repeated is how much was in it to
      // begin with, and a stack of four is already mud before the fold sees it.
      layerCount: 2,
      layerLifetime: 34,
      crossfade: 0.5,
      // Gentle, and the smallest budget of any preset on the flat path bar the
      // fractal's. The fold copies every motion into four wedges and the panes
      // copy the fold into four cells, so a pan the eye would barely find in a
      // plain frame arrives here as sixteen things moving at once (§6).
      zoomAmount: 1.16,
      panAmount: 0.05,
      rotateAmount: 0.02,
      // High, on the layerCount reasoning: two layers screening over each other
      // is nearly a single surface, and the mirror does not stack light.
      layerOpacity: 0.84,
      tintAmount: 0.24,
      // Up. A bright page repeated four times is four times as much of the frame
      // held near white, which is the one way this mode can wash out.
      keyBalance: 0.85,
      /*
       * Off, and this is the mode's defining refusal.
       *
       * The drift's fold channel walks the wedge count up a ladder that reaches
       * sixteen — which is what makes `tumbler` the mode it is, and is exactly
       * what this one must not do. Four wedges is not a setting here, it is the
       * subject: at twelve the frame is an ornament made of comic, at four it is
       * comic arranged by a mirror. So the drift stays off and the panes carry
       * the change instead.
       */
      wander: 0,
      // Low, and lower than the other fold presets. The pull-back is already a
      // schedule that moves the whole frame; the cycler is punctuation over it
      // rather than a second one. What it brings in lands *inside* a pane, which
      // is worth knowing: a tunnel cued here opens in every cell at once.
      psychedelia: 0.2,
      cycleInterval: 24,
      post: {
        /*
         * Deep, and 0.92 rather than 0.9 for a reason that is not about depth.
         *
         * The cycler's own kaleido pulse peaks at `k * 0.92` and only overrides
         * a deeper fold, so at exactly this value it can never take the wedge
         * count — which would be a pulse re-rolling four wedges into twelve,
         * the one event this preset exists to rule out. The eight percent of
         * unfolded coordinate left in is what keeps the mirror from reading as
         * a decal.
         */
        kaleido: 0.92,
        /*
         * Four. The chunkiest fold that is still a fold, and it agrees with the
         * panes: a mirror-tiled grid is a square symmetry, so a four-fold
         * rosette lands its own axes on the cell's edges instead of cutting
         * across them, and the grid reads as a window frame rather than as a
         * second pattern arguing with the first.
         */
        kaleidoSegments: 4,
        // Slow, and well under the breath it shares the frame with — a turn in
        // five minutes against a pull-back every fifty seconds. Enough that the
        // wedges are legible as a mirror rather than as a fixed mask, and not so
        // much that anything is travelling through them.
        kaleidoSpin: 0.02,
        // Nothing standing: the view sits on one frame and the breath is the
        // whole of the excursion, so every run has somewhere to open out *to*.
        pane: 0,
        // Two across, which is the pull-back the panel scale can afford — at
        // three the crops are a third of the size they were, and this preset is
        // built around crops big enough to see.
        paneGrid: 2,
        // The whole of it. Half-open panes are the least interesting frame here:
        // a mirror lattice that never resolves into either one picture or many.
        paneBreathe: 1,
        // A cycle every fifty-five seconds, so an opening is half a minute of
        // the view receding. Slow enough to read as the camera backing off; it
        // takes the tempo snap when a lock is held.
        paneRate: 0.018,
        // Modest, and pushed outward. A trail over a mirror is the one place a
        // smear stays coherent — it arrives in every wedge at once — but the
        // pull-back sweeps the whole frame through it, and at higher retention
        // that is a grey wash following the panes as they open.
        feedbackAmount: 0.3,
        feedbackScale: 1.004,
        chroma: 0.26,
        // Some. The fold and the pane edges are the composition, and flattening
        // the tone inside each region is what keeps them reading as edges rather
        // than as gradients that happen to turn a corner.
        posterize: 0.2,
        vignette: 0.42,
      },
    },
  },
  {
    id: "fractal",
    name: "Fractal",
    blurb: "Endless flight into a Julia set the panels themselves are bending.",
    overrides: {
      /*
       * The one mode here whose figure is not a symmetry of the frame but a set
       * in its own right: every pixel's orbit is followed under z -> z^2 + c, and
       * the page is read where that orbit passes closest to a ring. So the
       * filaments carry detail at every scale rather than at the four a fold
       * stops at, and what is *in* them is comic art rather than a colour ramp.
       *
       * Everything below is in service of two things the fold modes never had to
       * answer for. The figure is drawn at wildly different magnifications across
       * one frame, so the frame it is drawn from has to be simple, level and slow
       * or the detail is noise. And the walk — the seed crossing the Mandelbrot
       * cardioid — is not a motion of the picture but a *replacement* of it, one
       * set at a time, so it has to be the only schedule of consequence running.
       */
      /*
       * One, which is the whole stack, and the only preset here that runs the
       * flat path this way.
       *
       * It buys the vault's arrangement on a path that was not built for it: the
       * director spawns a replacement when the resident layer enters its fade,
       * so a page holds the frame alone for its whole dwell and the two fades
       * abut at the handover. That matters more here than anywhere else, because
       * the page is not what the frame is showing — it is what the figure is
       * *made of*, and two of them superimposed is a seed field driven by a
       * mixture of two comics, which is a figure shaped by neither.
       *
       * The dwell that falls out of the three numbers below is a little under a
       * minute of one page, which is the vault's pace.
       */
      layerCount: 1,
      layerLifetime: 76,
      // A fifth of the dwell at each end. Long, because a handover here is not a
      // change of what the figure is filled with — the page drives the seed, so
      // a new panel *bends the boundary* — and slow is what makes that read as
      // the fractal being reshaped rather than as a cut to a different one.
      crossfade: 0.45,
      // Some, but well under the default. There is only one slot, so a jitter
      // cannot pull two of them out of step here; all it does is keep the
      // handovers off a metronome.
      layerLifetimeJitter: 0.2,
      // Fine, where every other preset leaves this at seconds. Births quantise
      // to this grid, and with a single resident layer the wait between the
      // outgoing fade starting and its replacement being born is a dip in the
      // whole frame rather than in one of four layers. At half a second it is
      // three percent of the fade and gone.
      beat: 0.5,
      // Nearly still, and the strictest budget in the file. The fractal's own
      // magnification multiplies whatever the layer beneath is doing — a pan of a
      // few percent arrives in the deep filaments as a sweep — so the stack holds
      // almost still and every visible motion in this mode comes from the walk.
      zoomAmount: 1.12,
      panAmount: 0.03,
      rotateAmount: 0,
      // High, and higher than it could be with a stack: nothing is composited
      // over anything else here except during the handover, so the number that
      // would wash out four screened layers is simply how bright the page is.
      layerOpacity: 0.92,
      // The highest of the flat presets. The trap samples a small region of the
      // page and spreads it along a filament, so a bright patch is not a bright
      // patch here — it is a bright *thread*, repeated wherever the orbit passes
      // near it, and levelling the pages is the only thing that keeps the figure
      // from being read as a diagram of the brightest thing on screen.
      keyBalance: 0.9,
      tintAmount: 0.26,
      // Zero. The drift's fold channel is the kaleidoscope's — see `Wander` — so
      // it would lay a second symmetry over a figure that has its own.
      wander: 0,
      // Low, and lower than any other mode that has a subject. The walk is
      // already replacing the picture continuously; an effect swelling on top of
      // that is a second thing changing everything, which is what §6 rules out.
      // What is left through is punctuation — a fold or a mirror over the set for
      // a while — never a competing schedule.
      psychedelia: 0.18,
      cycleInterval: 26,
      post: {
        // High and standing. Also above the 0.8 the cycler's own julia pulse can
        // reach, which is deliberate: a pulse would re-seed the set mid-run, and
        // where a re-rolled fold is a new arrangement of the same picture, a
        // re-seeded Julia set is a different figure arriving in one step.
        julia: 0.85,
        /*
         * Deep, because this preset flies. The frame is a neighbourhood of the
         * fixed point rather than a view of the whole set — which is what the
         * seamless wrap is a statement about, and also the more interesting
         * picture: at this altitude the boundary is filigree across the frame
         * instead of a shape with the plane around it.
         *
         * Deeper than it needs to be for that, and the extra is bought for
         * nothing. The chart that makes the wrap invisible is a series about the
         * fixed point, so its error falls with the *cube* of the frame's radius:
         * halving this took the worst-case mismatch at a wrap from around two
         * percent of the frame to under a fifth of one — a couple of pixels.
         * What it costs is supposed to be a narrower view, except that the thing
         * being viewed is self-similar, so a frame half as wide around the same
         * point is the same picture. There is no third side to that trade.
         */
        juliaZoom: 0.05,
        // Out at the filigree end of the walk. Lower is a rounder set with a
        // large interior, and an interior is the one place orbits converge —
        // which on screen is a wide flat region the anchor then has to rescue.
        juliaShape: 0.88,
        // Forward, at six percent a second — the figure doubles about every
        // twelve. This is the mode's principal motion and everything else here
        // is budgeted under it.
        //
        // Set from the calm end of the speed control rather than the middle of
        // it: watched on the ladder, the rung worth staying on was the slowest,
        // so that rung is what the middle does now and what the ladder's reach
        // buys is speed rather than calm. Which is the §6 rule arriving where it
        // always does — a piece slowly becoming something else — by way of a
        // mode that had to be flown at to find out how slowly.
        juliaFlight: 0.06,
        // The walk, at about a tenth of the flight's rate rather than level with
        // it. Two schedules changing the figure at once is the thing §6 does
        // rule out — so the flight travels and the walk merely ages: a full
        // circuit takes a quarter of an hour, which reads as the country
        // changing rather than as a second motion.
        juliaSpin: 0.007,
        // A ring rather than a point. A point trap draws the page in a spray of
        // dots where orbits happen to pass the origin; opened to a ring, the trap
        // set is a curve, and a curve is what the filaments are drawn along.
        juliaTrap: 0.55,
        // Under 1, so each filament carries a region of the page rather than the
        // whole of it. That is what makes a filament read as being *made of*
        // something — the crop is coherent along its length instead of being a
        // whole page compressed into a hair.
        juliaSpread: 0.55,
        /*
         * The escape-time banding, and the answer to a flight that read as the
         * picture merely getting bigger.
         *
         * This is the only term in the map that is not affine anywhere. Its
         * contours wrap the set at every scale, the flight sweeps them outward
         * and replaces them from the middle, and each one carries a different
         * crop — so what passes the eye is layers of comic arriving out of the
         * centre rather than one image being enlarged.
         *
         * Held under what it could be, because it is also the steepest gradient
         * in the map: depth runs away at the boundary of the set, so a large
         * excursion here is a sampling rate no pixel can follow and the page
         * arrives averaged rather than drawn. Surveyed across the frame, a half
         * is about where a fifth of the picture is still being averaged away and
         * half of it is legible as artwork.
         */
        juliaDepth: 0.5,
        /*
         * Half, which is the number that decides how blurry this mode is
         * allowed to get, and it is worth being explicit about the direction.
         *
         * The anchor is a fraction of the plain frame added to the sampling
         * coordinate, so it is also the floor under the map's derivative — and
         * the largest enlargement anything can suffer is its reciprocal. At a
         * fifth that was five times, on a page the compositor has usually
         * already enlarged once, which is the soft over-blown patch. At a half
         * it is two, and a crop at two times is still a face or a balloon that
         * can be read as one. That legibility is the whole reason for the value:
         * it is what puts recognisable comic in the frame rather than an
         * ornament made out of comic.
         *
         * What it costs is travel. This is the one term that cannot move with
         * the flight — it would have to jump by a whole factor of lambda at the
         * wrap — so every part of it is frame that does not fly. The banding
         * carries the motion instead, and the mirror turns even this slowly.
         */
        juliaAnchor: 0.5,
        /*
         * Large, and it is the other half of the anchor's argument — the half the
         * anchor could not make on its own.
         *
         * The anchor decides how far the page may be enlarged. What it cannot
         * decide is whether any of it can be *read*, and that is a question about
         * regions rather than about pixels: the trap and the band rewrite the
         * crop by a tenth of the page across the width of a face, so every
         * sample was a true sample of the panel and no feature of the panel ever
         * survived. A fractal painted in a comic's colours, which is precisely
         * the wallpaper the bind exists to prevent, arriving by the other road.
         *
         * Flattened into facets this size — a sixth of the frame, so a handful
         * of them across it rather than a mosaic — each one is an affine crop at
         * twice its own size, which is a face or a balloon and unmistakably one.
         * The excursion between facets is untouched, so the figure still runs
         * through as much of the page as it did; it is only inside a facet that
         * the page now holds still long enough to be seen.
         *
         * Large rather than middling on the same reasoning as the panel scale
         * everywhere else in this file: a few big crops read as comic, a field
         * of small ones reads as texture, and texture is what this preset had.
         */
        juliaFacet: 0.85,
        /*
         * A fifth of the frame, down from the third this carried when it was the
         * only thing here that made the panel plain.
         *
         * Everything else worked on the figure's own sampling and every bit of it
         * helped and none of it was enough, because a crop at twice its size,
         * folded into a wedge of a six-fold mirror with a trail over it, is an
         * ornament however coherently it is sampled. So the plates stopped
         * trying: a share of the frame that carries no figure at all, only the
         * frame's own coordinate, and every one of them carrying the *same*
         * coordinate — not a scatter of crops but a single image behind a
         * fractal stencil, which the eye joins up across the figure between them.
         *
         * They still do that and it is still worth a fifth of the frame. What
         * has changed is that they are no longer the only place the panel is
         * legible: the chunks below carry it *through* the figure rather than
         * beside it, so the plates can go back to being what they read best as,
         * which is a few windows cut in something, rather than a third of the
         * picture held back from it.
         */
        juliaPlate: 0.2,
        /*
         * Four wedges, which is the chunkiest fold that is still a fold.
         *
         * What the plates were missing was not size or share, it was motion.
         * Everything else in this preset is travel — the flight, the drift, the
         * bands sweeping out — and the windows held perfectly still through all
         * of it, which stopped reading as windows cut in a figure and started
         * reading as the picture the figure was being drawn on. Exactly the
         * relation this mode exists to invert.
         *
         * A fold is the motion that does not cost anything: the page sweeps and
         * reflects through itself and never arrives from anywhere, so there is
         * no second journey competing with the flight. And at four it is still
         * a quarter of the plane a wedge, which is a face's worth of undistorted
         * comic — the legibility the plates are here for survives it. At six it
         * would be the same rosette as the figure around it, which is the whole
         * frame ornament and nothing left to say what of.
         */
        juliaPlateFold: 0.5,
        /*
         * High, and it is the answer the two settings above are both working
         * around rather than a third thing stacked on them.
         *
         * The facets make the figure's sampling legible and the plates give a
         * share of the frame up entirely, and both are concessions to the same
         * fact: the page was behind the fractal. It arrived at the frame's own
         * scale, in pieces the fractal chose, so the best either could do was a
         * readable crop *next to* a figure. The chunks make the page the
         * material instead. The set's own cells — bounded by its equipotentials
         * and its external rays — each carry one whole piece of panel, and the
         * winding doubles at every contour, so the same pieces recur at half
         * their size one band deeper and half again the band after. Chunky and
         * legible at the rim, subdividing into filigree at the boundary, all of
         * it made of comic.
         *
         * Not the whole way to 1, because what it is mixed against is the
         * displacement, and the displacement is what draws the filaments the
         * cells are cut along. At 1 the frame is cells edge to edge and the
         * figure is a stained-glass window; a quarter of the old sampling left
         * in keeps the trap's arcs running through them.
         */
        juliaChunk: 0.75,
        /*
         * Five copies round a winding, which is the middle of the slider and is
         * where it is for a reason rather than by taste: at five, a cell's own
         * conformal proportions — TAU across against log 2 down — come out at
         * the frame's aspect, so a panel arrives in a cell the shape it already
         * is. Either side of it every copy in the frame is stretched or squashed
         * by the same factor for the whole run, which is the sort of error that
         * is invisible in a still and unmistakable in a minute of one.
         *
         * It is not the count on screen in any case — that is set by how wide
         * the contours are at this altitude, and by the floor under how small a
         * cell may get before the pixels go back to the displacement. This only
         * decides how far the ladder starts up, and the dynamics double it at
         * every contour inward.
         */
        juliaChunkGrid: 0.5,
        /*
         * A third of a half-frame, which is as much as this can be without
         * costing the thing it is decorating.
         *
         * The flight descends onto one point and the frame was pinned to it, so
         * there was one still place on screen and it was the middle, forever.
         * Drifting the frame across the point leaves the descent exactly as it
         * was and moves only where it is happening — the vanishing point wanders,
         * the material being magnified is not the same material all run, and
         * under the six-fold mirror above it wanders in every wedge at once.
         *
         * Not further, because the two correction terms that make the flight's
         * wrap invisible are a series about the fixed point, and drift is radius
         * for that series to be wrong over. At a third the seam's mismatch is
         * still inside a pixel or two; at the top of the slider it is a smudge
         * once a minute.
         */
        juliaDrift: 0.34,
        /*
         * Square, nearly. The dynamics decide where the filaments *are*; this
         * decides what they are made of, because the trap set is the curve the
         * page is picked up along. Against the round norm every filament is an
         * arc and the picture reads as something poured; against the Chebyshev
         * norm the same orbits trap on straight sides meeting at corners.
         *
         * Not the whole way: at exactly 1 the corners of the trap square land
         * hard, and a little of the round norm left in is what keeps the joins
         * from ringing at the scale the mip chain cannot help with.
         */
        juliaEdge: 0.85,
        // High. This is what makes the panels the fractal's material rather than
        // its paint: the page's own shapes decide where along each orbit it is
        // picked up and which contour carries which crop, so a change of panel
        // redraws the figure. It is deliberately barred from the seed — see the
        // note in the shader — which is the one coupling that would have made the
        // flight unable to close.
        juliaBind: 0.75,
        /*
         * The mirror, and it is placed *before* the set rather than over it.
         *
         * Everything in the coordinate chain ahead of the fractal is inherited by
         * it, so folding here does not lay a kaleidoscope on top of a finished
         * picture — the set itself is drawn in folded coordinates and comes out
         * as six mirrored wedges of genuine fractal, seams and all. Which is also
         * what stops the figure living in one corner: the flight has a single
         * centre and the interesting side of the boundary is wherever it is, and
         * six-fold symmetry puts that side in every sector of the frame at once.
         *
         * Deep enough to read as a mirror rather than as a suggestion of one — a
         * partial fold is a smear, and a smear over a flowing map is exactly the
         * liquid this is here to firm up.
         */
        kaleido: 0.8,
        kaleidoSegments: 6,
        // Slow, and the only rotation in the mode. The flight travels straight
        // out of the centre, so this is what turns that into a spiral and walks
        // the energy round the frame — a turn every four minutes or so.
        kaleidoSpin: 0.026,
        // Modest, and pushed outward. The set is already a thicket of thin bright
        // lines, and a long trail over that fills the gaps between them with grey.
        feedbackAmount: 0.32,
        feedbackScale: 1.005,
        chroma: 0.26,
        // A little, where this preset had none. Between the bands and the fold
        // the frame now has edges in it, and flattening the tones inside each one
        // is what keeps them reading as edges rather than as a gradient that
        // happens to turn — which was the liquid look.
        posterize: 0.16,
        vignette: 0.42,
      },
    },
  },
  {
    id: "undertow",
    name: "Undertow",
    blurb: "A liquid domain warp with concentric ripples — the frame never sits still.",
    overrides: {
      layerCount: 2,
      layerLifetime: 34,
      crossfade: 0.55,
      zoomAmount: 1.2,
      panAmount: 0.1,
      rotateAmount: 0.03,
      psychedelia: 0.45,
      cycleInterval: 16,
      collage: 0.5,
      post: {
        warp: 0.65,
        warpScale: 2.4,
        warpSpeed: 0.3,
        ripple: 0.4,
        rippleFreq: 16,
        feedbackAmount: 0.5,
        feedbackScale: 1.008,
        chroma: 0.35,
        vignette: 0.4,
      },
    },
  },
  {
    /*
     * Undertow's opposite number: the same water, seen from above rather than
     * from inside it.
     *
     * Undertow is one wave train centred on the viewer, and everything in the
     * frame is inside it. This is four sources that are not the viewer, each
     * one firing drops that spread and die, with plain page in between — so
     * what the eye reads is a place rather than a treatment, and it has to keep
     * finding the next one.
     */
    id: "downpour",
    name: "Downpour",
    blurb: "Rain landing on the page: rings spreading from a few places at once, and stillness between them.",
    overrides: {
      layerCount: 2,
      layerLifetime: 30,
      crossfade: 0.5,
      zoomAmount: 1.16,
      panAmount: 0.08,
      rotateAmount: 0.02,
      psychedelia: 0.4,
      cycleInterval: 18,
      collage: 0.4,
      post: {
        pond: 0.8,
        // Four sources, each reaching about a third of the frame's height:
        // between them they cover roughly half of it, which is the balance the
        // whole preset is about.
        pondSources: 4,
        pondReach: 0.32,
        // Two and a half rings inside one of those.
        pondFreq: 48,
        // Drops rather than pools. The stillness between them is what a pond of
        // standing waves cannot give.
        pondBurst: 0.9,
        pondSwirl: 0.15,
        pondRate: 0.26,
        // A short trail, so a ring that has passed leaves something behind it
        // and the frame is not empty the moment a drop dies.
        feedbackAmount: 0.42,
        feedbackScale: 1.004,
        // The rings are the only thing bending the frame, and dispersion is
        // what turns a bend into glass — see post.disperse.
        disperse: 0.4,
        chroma: 0.22,
        vignette: 0.38,
      },
    },
  },
  /*
   * Temporarily withheld, as above.
   *
  {
    id: "press",
    name: "Press",
    blurb: "A misfed press: plates off register, screens beating into rosettes, ink into newsprint.",
    overrides: {
      layerCount: 3,
      layerLifetime: 24,
      crossfade: 0.45,
      zoomAmount: 1.18,
      panAmount: 0.08,
      rotateAmount: 0.03,
      tintAmount: 0.12,
      keyBalance: 0.8,
      // The cycler can run warm here in a way it cannot on the geometric modes.
      // Everything the print group pulls in is a property of the press rather
      // than a motion of the frame, so none of it is a second schedule moving the
      // picture against the first — which is the constraint that keeps psychedelia
      // down everywhere else.
      psychedelia: 0.5,
      cycleInterval: 15,
      post: {
        halftone: 0.8,
        halftoneScale: 1.05,
        // Standing values, all four of them, because none of these is legible as
        // a pulse: a plate drifting off register is a state the press is in, and
        // the cycler's job here is to deepen it rather than to introduce it.
        moire: 0.5,
        moireSpread: 0.07,
        benday: 0.45,
        misreg: 0.55,
        misregSpread: 0.005,
        bleed: 0.4,
        bleedRadius: 1.8,
        paper: 0.55,
        posterize: 0.45,
        // Very low. Newsprint does not have an afterimage, and a trail on top of
        // a dot screen smears the screen into a grey that undoes all of the above.
        feedbackAmount: 0.1,
        chroma: 0.04,
        vignette: 0.3,
      },
    },
  },
  */
  {
    id: "emulsion",
    name: "Emulsion",
    blurb: "Ink in water, with a reaction spreading through it and the highlights bleeding.",
    overrides: {
      layerCount: 2,
      layerLifetime: 32,
      crossfade: 0.55,
      zoomAmount: 1.15,
      panAmount: 0.09,
      rotateAmount: 0.02,
      tintAmount: 0.28,
      // The drift is deliberately *off* despite the flow field reading its
      // heading. Turning it on would also bring the fold up — that is what the
      // channel does — and this mode is not a kaleidoscope. So the current comes
      // from the director's fallback curve instead, which is slower than the
      // drift's own heading and suits a field that takes half a minute to build.
      wander: 0,
      psychedelia: 0.3,
      cycleInterval: 20,
      collage: 0.5,
      post: {
        // Rings of dye round the ink, carried off by the same current.
        aura: 0.3,
        auraBands: 6,
        auraReach: 0.06,
        auraRate: 0.12,
        flow: 0.5,
        flowScale: 2.4,
        flowDecay: 0.975,
        react: 0.4,
        reactFeed: 0.037,
        reactKill: 0.062,
        reactScale: 1.7,
        bloom: 0.35,
        bloomThreshold: 0.66,
        bloomRadius: 0.026,
        // Standing dispersion, on the same reasoning as zoink's: both fields are
        // smooth displacements, so both of them refract.
        disperse: 0.14,
        feedbackAmount: 0.44,
        feedbackScale: 1.005,
        chroma: 0.3,
        vignette: 0.42,
      },
    },
  },
  {
    id: "lucid",
    name: "Lucid",
    blurb: "Oil on the page, light moving over it, and every line still where it was drawn.",
    overrides: {
      /*
       * The one preset built around effects that cost the drawing nothing.
       *
       * Every other warm mode in the file trades legibility for structure and
       * tunes the trade: the folds and the fractal reach a depth past which
       * there is no page left to read, so their psychedelia is held down and
       * their cycle is slowed to keep the frame from being two schedules at
       * once. The five effects standing here have no such depth. The slick adds
       * colour that sums to no light, the caustic net only shades, the wake is
       * identity wherever the frame is still, the neon draws with the panel's
       * own linework, and the melt is bounded by the feature it reads. So this
       * runs warm for `press`'s reason and then further, because unlike the
       * press these do not merely decline to move the frame — they decline to
       * cost it anything.
       */
      layerCount: 2,
      layerLifetime: 30,
      crossfade: 0.5,
      // Modest, all three. What is worth looking at here is the page and what
      // is happening to it, and a stack that is already zooming and turning
      // hard gives the wake a great deal of movement to colour before the
      // cycler has asked for any.
      zoomAmount: 1.16,
      panAmount: 0.09,
      rotateAmount: 0.025,
      tintAmount: 0.2,
      // High. The neon keys off the frame's darkness and the sheen off its
      // tone, so both of them read a page with a blown corner as a piece about
      // that corner. Levelling first is what keeps them reading as the drawing.
      keyBalance: 0.8,
      psychedelia: 0.55,
      cycleInterval: 16,
      collage: 0.4,
      post: {
        // The slick, deepest of the standing set: it is the one that restates
        // every colour in the frame and the one that cannot cost a value.
        sheen: 0.55,
        sheenBands: 3.2,
        // Slow enough that a band takes the better part of a minute to cross
        // the greys, which is where §6 asks a standing schedule to sit.
        sheenDrift: 0.014,
        caustics: 0.4,
        causticsScale: 3.2,
        causticsSpeed: 0.045,
        // Low, and the lowest of the five deliberately. A lit line is the most
        // *legible* thing here and therefore the most easily overdone: past
        // about a third the ink stops reading as ink and the page becomes a
        // wireframe of itself.
        neon: 0.3,
        neonHue: 0.58,
        neonSpread: 0.35,
        neonWidth: 1.5,
        // Standing, and it costs a mip chain of the frame every frame — the
        // fractal's bill, on a preset that runs no fractal. Worth it here: the
        // melt is the only one of the five that is a *deformation*, so without
        // it the mode is five treatments over a frame that is merely drifting,
        // and the coarse grain makes it two or three slow tongues rather than a
        // churn.
        melt: 0.3,
        meltLevel: 7,
        // Down the frame.
        meltAngle: 1.5708,
        // Standing too, and this one keeps the history ring live — two frames
        // of VRAM and a blit a frame. It buys the mode's signature: a page
        // drifting under a fixed camera fringes warm behind and cool ahead
        // without anything else in the chain having to move.
        wake: 0.22,
        wakeSpread: 0.18,
        // Modest, and under the ceiling the smear works to: the trail is here to
        // give the wake somewhere to sit rather than to smear on its own.
        feedbackAmount: 0.35,
        feedbackScale: 1.004,
        chroma: 0.1,
        vignette: 0.38,
      },
    },
  },
  /*
   * Temporarily withheld, as above.
   *
  {
    id: "chronoscope",
    name: "Chronoscope",
    blurb: "The frame as a solid of time — every band of it read from a different moment.",
    overrides: {
      layerCount: 3,
      layerLifetime: 28,
      crossfade: 0.5,
      zoomAmount: 1.3,
      panAmount: 0.12,
      rotateAmount: 0.04,
      layerOpacity: 0.8,
      tintAmount: 0.25,
      // Low. The frame is already showing several seconds of itself at once, and
      // a cycled effect swelling across that is legible in every band at a
      // different moment — which reads as several effects rather than one.
      psychedelia: 0.35,
      cycleInterval: 18,
      post: {
        // Held under where it could go, because the ring is fed from the finished
        // frame and therefore from the slit-scan's own output. A band reading ten
        // slices back reads a frame whose own bands were reading ten slices back
        // from *there*, so the apparent age compounds well past what slitDepth
        // asks for. That compounding is the effect and it is stable — every
        // generation still takes a third of itself fresh — but at higher standing
        // values the far end of the ramp is much older, and much more smeared,
        // than the setting reads as. The cycler is free to push past this
        // transiently; a preset should not sit there.
        slit: 0.55,
        slitAxis: 0.35,
        slitLuma: 0.25,
        slitDepth: 0.55,
        // The corridor rather than the spiral. With the picture already reading
        // itself out of the past, a trail that recedes and is gone would be the
        // one part of the frame with no depth in time.
        feedbackAmount: 0.5,
        feedbackScale: 1.008,
        feedbackDroste: 0.6,
        drostePeriod: 1.6,
        drosteInner: 0.07,
        chroma: 0.28,
        vignette: 0.45,
      },
    },
  },
  */
  {
    id: "prism",
    name: "Prism",
    blurb: "A turning many-sided body, a different detail of one page on every face.",
    overrides: {
      stageKind: "prism",
      /**
       * How long one page owns every face of the body.
       *
       * The scene's slots are sequential, so unlike the quad scenes this number is
       * the real interval between changes rather than half of one — a little over a
       * minute of a page being turned around and read from every side. The handover
       * repaints the whole object, which is the largest event in the scene and
       * should therefore be the rarest.
       */
      layerLifetime: 74,
      /**
       * Short, and paired with the sequential residency the scene declares.
       *
       * A sixth of the dwell is twelve seconds of dissolve at each end of a tenancy,
       * with the outgoing fade abutting the incoming one so the two are exact
       * complements and the body's brightness never moves. For the minute between
       * them there is exactly one page on the object — which is the reason this is
       * not simply 1, and the same reason the vault's is not.
       */
      crossfade: 0.18,
      // Zero. The alternation only stays exact while both slots run the same
      // lifetime; any jitter and the fades stop abutting, which puts a notch in the
      // frame's brightness at every handover.
      layerLifetimeJitter: 0,
      tintAmount: 0.22,
      keyBalance: 0.8,
      stageScale: 1,
      // High, and affordable for the vault's reason: the body is drawn once per
      // pixel — only its near side, and only one page at a time — so there is never
      // more than one surface worth of light in the frame.
      stageOpacity: 0.68,
      // Held toward the gem. The drum is where it opens out to, not where it lives:
      // rounded off, the body loses its corners, and a body with no corners has no
      // faces for the crops to hand over at.
      stageMorph: 0.32,
      stageMorphRate: 0.0032,
      // Wide enough that the near face foreshortens visibly against the two beside
      // it. That difference is the whole of what says this is a solid.
      stageFov: 62,
      // Slow. This is the only thing that brings a new face round, so it is also
      // what decides how long you get to look at one — about four minutes for a
      // full revolution, or forty seconds a face.
      stageSpin: 0.026,
      stageFlight: 0,
      stageSolids: 0,
      // On top of the scene's own standing undulation, which is what keeps the body
      // from ever settling into the ideal solid it is heading toward.
      stageDisplace: 0.2,
      stageDisplaceRate: 0.11,
      psychedelia: 0.15,
      cycleInterval: 24,
      post: {
        // Low. The body fills the middle of the frame, so the trail is a copy of a
        // bright frame rather than of a mostly dark one, and the feedback path
        // accumulates with max().
        feedbackAmount: 0.24,
        feedbackScale: 1.004,
        // A six-fold fold against a six-sided body. The two agree, so the rosette
        // lands on the object's own symmetry rather than cutting across it.
        kaleido: 0.26,
        kaleidoSegments: 6,
        kaleidoSpin: 0.012,
        chroma: 0.24,
        vignette: 0.44,
      },
    },
  },
  {
    id: "vault",
    name: "Vault",
    blurb: "Endless flight down a tube papered with one comic page.",
    overrides: {
      stageKind: "vault",
      /**
       * How long one page owns the entire corridor. The longest dwell in the engine.
       *
       * The handover is the largest single event in the scene — the wall *is* the
       * frame, and there is nothing else in it to distract from a wall becoming a
       * different wall — so it should be rare. The scene's slots are sequential, so
       * unlike everywhere else this number is the real interval: a change a little
       * over a minute apart, not one every half-dwell.
       */
      layerLifetime: 80,
      /**
       * Short, and paired with the sequential residency the scene declares.
       *
       * A fifth of the dwell is eight seconds of dissolve at each end of a tenancy,
       * and the stage abuts the outgoing fade against the incoming one — so the two
       * are exact complements for those eight seconds and the wall's brightness
       * never moves, while for the sixty-odd seconds between them there is exactly
       * one page on the tube. That last part is the reason this is not simply 1:
       * two slots crossfading over a *whole* dwell is a corridor permanently
       * papered with two superimposed comic pages, which is not a wallpaper made of
       * one image at all.
       */
      crossfade: 0.2,
      // Zero. The alternation only stays exact while both slots run the same
      // lifetime — any jitter and the fades stop abutting, which puts a notch or a
      // bump in the wall's brightness at every handover.
      layerLifetimeJitter: 0,
      tintAmount: 0.22,
      keyBalance: 0.78,
      // Scales the tube's radius here rather than a quad's size — a wider corridor
      // rather than bigger pages, since the page is already the corridor.
      stageScale: 1,
      // The highest in the engine, and affordable because of the handover above:
      // there is only ever one wall's worth of light in the frame.
      stageOpacity: 0.72,
      // Held nearer the straight corridor. The barrel is where it opens out to,
      // not where it lives — a tube that spends half its time as a cavern stops
      // reading as a tube at all.
      stageMorph: 0.3,
      stageMorphRate: 0.003,
      // Wide. The tunnel's whole effect is in how fast the wall foreshortens, and
      // that is what field of view means.
      stageFov: 74,
      // Spent as a helical twist of the wallpaper rather than a roll of the
      // corridor — see the note in the scene. Slow: the twist is the only thing
      // turning here, and a corridor that spirals briskly is a corridor nobody can
      // read the walls of.
      stageSpin: 0.018,
      // Travel along the tube, in world units per clock second. A page is about
      // eleven units tall on this wall, so this is one passing every fourteen
      // seconds — flight, but at a pace that lets the wall be looked at rather
      // than merely registered as moving.
      stageFlight: 0.8,
      // The corridor breathes: the only motion here that moves geometry rather
      // than texture, and it moves the wall sideways past the eye, never at it.
      stageDisplace: 0.5,
      stageDisplaceRate: 0.1,
      // Nothing to place them in. The scene declares no solid panels — a solid in
      // the middle distance is something the flight closes on, and this corridor is
      // built so that nothing ever arrives.
      stageSolids: 0,
      psychedelia: 0.2,
      cycleInterval: 22,
      post: {
        // Lower than the quad scenes'. The wall fills the frame, so the trail is a
        // copy of a bright frame rather than of a mostly dark one, and the feedback
        // path accumulates with max().
        feedbackAmount: 0.22,
        feedbackScale: 1.006,
        chroma: 0.3,
        // Modest, and lower than the quad scenes'. The tube's own grazing falloff
        // is already darkening the middle of the frame; a strong vignette darkens
        // the outside as well and leaves the whole picture flat and dim.
        vignette: 0.42,
      },
    },
  },
  {
    id: "wormhole",
    name: "Wormhole",
    blurb: "The same endless tube, with the whole effect pool arriving down it.",
    overrides: {
      stageKind: "vault",
      /*
       * The vault's corridor run as a piece that keeps changing rather than one
       * that holds still — the vault with zoink's appetite, on the reading that
       * those two are not opposites. Zoink's variety is entirely the cycler,
       * which is a post chain and therefore has no opinion about what is
       * underneath it; the vault's discipline is entirely the scene and the
       * handover. So the corridor keeps every rule that makes it a corridor —
       * one page, one continuous wall, nothing that ever arrives at the lens —
       * and everything that changes arrives as weather happening *to* the tube.
       *
       * The tuning below is that sentence three times over: the stage is the
       * vault pushed a little further into the flight, the standing post is the
       * two effects that are themselves corridors, and the ceilings are under
       * the vault's everywhere the cycler will be adding light.
       */
      // Shorter than the vault's eighty seconds, and the cycler is the whole
      // reason for the difference. There a page change was the only event in the
      // piece and had to be rare enough to read as one; here something arrives
      // every fifteen seconds or so, and a wall that outlasts four of those
      // stops reading as a wall that ever changes at all.
      layerLifetime: 64,
      // Still a fifth of the dwell, and still abutting: about thirteen seconds
      // of dissolve at each end of a tenancy and forty seconds between them with
      // exactly one page on the tube. The single-page rule is the vault's and
      // survives here intact — see the note there for why it is not simply 1.
      crossfade: 0.2,
      // Zero, for the vault's reason: the alternation only stays exact while
      // both slots run the same lifetime.
      layerLifetimeJitter: 0,
      tintAmount: 0.28,
      // Higher than the vault's. The cycler's structural effects — the folds,
      // the orbit trap, the slit — all redraw the frame as a function of what is
      // bright in it, so a page with one blown corner becomes a piece *about*
      // that corner for as long as the pulse lasts. Levelling the pages first is
      // what keeps those effects reading as shapes rather than as a diagram of
      // the brightest thing on the wall.
      keyBalance: 0.86,
      stageScale: 1,
      // Well under the vault's 0.72, and this is the number that pays for
      // everything else here. The wall already fills the frame, the cycler puts
      // bloom, smear and chroma on top of it, and the trail keeps its maximum
      // rather than decaying toward it. A tube at the vault's brightness with
      // three effects stacked on it is a white tube.
      stageOpacity: 0.6,
      // Held nearer the straight pipe, as the vault holds it, with a little more
      // swing left over: the cavern end is worth more on this preset, because a
      // standing mirror and a wrapped trail both read differently against a wall
      // that is opening out than against one that is parallel.
      stageMorph: 0.34,
      stageMorphRate: 0.0028,
      // Wider than the vault's 74°. How fast the wall foreshortens is the whole
      // of what says tunnel, and this is the preset that commits to saying it.
      stageFov: 78,
      // The wallpaper's wind, unchanged in rate from the vault's: a full wind
      // and unwind takes about five minutes, which is where a formation's slow
      // schedules are meant to sit.
      stageSpin: 0.018,
      // Up from the vault's 0.8 — a page's height of wall every ten seconds
      // rather than every fourteen. This is the one knob here that is purely
      // about the flight feeling like one, and it is the safest thing in the
      // file to push: the travel is a texture scroll, so it has no acceleration
      // to be sudden about, and nothing in the scene translates, so a faster
      // corridor still cannot hand anything past the lens.
      stageFlight: 1.1,
      // The corridor breathing, a little deeper than the vault's. Still the only
      // motion here that moves geometry rather than texture, and still moving
      // the wall sideways past the eye rather than toward it.
      stageDisplace: 0.6,
      stageDisplaceRate: 0.1,
      // Nothing to place them in, exactly as in the vault: a solid in the middle
      // distance is something the flight closes on, and this corridor is built
      // so that nothing ever arrives.
      stageSolids: 0,
      /*
       * The point of the preset.
       *
       * Zoink's 0.9 is the reference and this sits just under it, which still
       * buys the full three overlapping pulses — the count is `1 + round(amount
       * * 2)`, so anything from 0.75 up is three — while taking something off
       * every pulse's peak and a little off the rate. That gap is deliberate and
       * it is the same distinction the scene makes: there is a page on the wall
       * to be looked at here, where zoink's page is only material for the
       * effects, so the effects are asked to be weather over the corridor rather
       * than to be the subject.
       */
      psychedelia: 0.78,
      // Under zoink's, above everything else's, which is this preset's whole
      // relationship to its parents: there is a page on the wall to be looked
      // at here, so the colour it was printed in is worth more than it is in
      // zoink, but the effects are still meant to be weather, and
      // weather that may not touch the colour is half a pool.
      colorFidelity: 0.45,
      // Between the two parents': a pulse every fifteen seconds or so at this
      // depth, against zoink's eleven and the vault's twenty-five. With three
      // slots that is nearly always two things running and often three.
      cycleInterval: 18,
      collage: 0.5,
      // Zero, which is the default, and worth stating rather than inheriting:
      // the drift moves the composition's own parameters on a second schedule,
      // and with the cycler this busy that would be two schedules moving the
      // frame at once, which is the one combination the pacing rule rules out.
      wander: 0,
      /*
       * And the answer to the objection the paragraph above raises about
       * itself: a preset whose whole proposition is "the vault with zoink's
       * appetite" spends every minute of its run at the appetite, and three
       * effects deep for twenty minutes is not busy — it is a texture, and the
       * corridor it is weather over stops being visible at all.
       *
       * So every three minutes or so the weather lifts for about a minute. The
       * folds and the maps go — the standing six-fold mirror and the wrapped
       * trail with them, since by the time the clearing runs they are the same
       * parameters as anything the pool has installed — the cycler drops to a
       * single shallow slot, and what is left on screen is the vault: one page,
       * one continuous wall, a flight down it, and nothing between the eye and
       * the page. Then it all comes back.
       *
       * Deep, at 0.8, and the depth is the whole point rather than a safety
       * margin. At 0.5 the clearing is the same piece being quieter, which is
       * not a change of state; at 0.8 the mirror is at a fifth of its standing
       * depth and reads as gone, while the pool still lands something every
       * twenty seconds at a tenth of its usual depth — a warp, a press drifting
       * out of register, a slick — so the corridor is plainly a corridor and
       * plainly not the vault preset. That last part is what the number is
       * bought for: this is the vault as *this* piece plays it, not a quotation
       * of another one.
       *
       * The flight opens up by half as it clears, which is the one thing the
       * clearing adds rather than takes away, and the reason the stretch reads
       * as somewhere the piece has gone rather than as a pause in it: a page's
       * height of wall every seven seconds instead of every ten, arriving over
       * the same nine-second ramp as the mirror leaving.
       */
      clearing: 0.8,
      // A little over the default three minutes, so the clearing sits inside
      // the cycler's own chapters rather than beating against them: at this
      // spacing a movement of three to seven minutes contains one or two, and
      // no two consecutive clearings arrive at the same point in one.
      clearingInterval: 200,
      post: {
        /*
         * The trail read as a corridor rather than as a receding smear — the
         * cycler's own `corridor` effect, stood up as this preset's resting
         * state, and the standing choice the theme argues for on its own.
         *
         * A scaled trail recedes toward the vanishing point and is gone, which
         * is a second tunnel running the opposite way to the one the geometry is
         * flying down. A log-polar one wraps instead, and hands the trail back
         * in from the outside forever, so the corridor and its own history agree
         * about which way the frame is going.
         *
         * Left under what the cycler can reach, rather than at the 0.6 the
         * withheld chronoscope stands it at: the pulse only takes the parameter
         * if it is deeper than what is already there, so standing this high
         * would quietly delete the corridor effect from the pool this preset
         * exists to open up. At 0.4 the wrap is the resting state and a pulse
         * still has somewhere to go.
         */
        feedbackDroste: 0.4,
        // Up from the vault's 0.22, because a wrap with nothing in it is nothing
        // at all — and still under the 0.7 ceiling the cycler's own corridor
        // works to, for the vault's reason: the wall fills the frame, so the
        // trail is a copy of a bright frame, and the path accumulates with
        // max().
        feedbackAmount: 0.3,
        feedbackScale: 1.006,
        // The stride of the wrap. Shared by design with the frame's own regress,
        // so a cycled droste landing on top of this one agrees with it about how
        // far apart the copies sit.
        drostePeriod: 1.7,
        drosteInner: 0.08,
        /*
         * A standing six-fold mirror, and the one number here chosen against an
         * engine constant rather than by eye.
         *
         * The fold's centre is the frame's centre, which on this scene is the
         * vanishing point — so the mirror lands on the corridor's own radial
         * symmetry instead of cutting across it, the way prism's six wedges land
         * on a six-sided body. The depth is then deliberately above the cycler's
         * `SEGMENT_CLAIM` of 0.35: below that threshold a kaleido pulse brings
         * its own wedge count, which is an integer and therefore arrives between
         * two frames. On a mode with no fold of its own that is invisible, which
         * is why prism and band can sit under it; on this one, where the mirror
         * is part of what the tunnel is, it would cut the corridor into a
         * different number of pieces twice per pulse. Above the threshold a
         * pulse can only deepen the mirror that is already there.
         */
        kaleido: 0.38,
        kaleidoSegments: 6,
        // Slow, as everywhere the fold is standing rather than passing through:
        // the turn is only there to keep the mirror from reading as wallpaper.
        kaleidoSpin: 0.01,
        // Standing dispersion, on zoink's reasoning and more so. It refracts
        // whatever is already bending and does nothing at all otherwise, so it
        // costs nothing at rest — and on this preset there is nearly always
        // something bending for it to act on.
        disperse: 0.2,
        chroma: 0.34,
        // A little, standing. Solarisation is the one colour effect in the pool
        // that takes light *out* of the highlights rather than adding to them,
        // which on a frame this bright is worth having as a floor rather than
        // only as occasional punctuation.
        solarize: 0.1,
        /*
         * And `tunnel` left at zero, which is the one omission worth a line.
         *
         * The obvious knob for a preset named this is the post chain's own
         * perspective map, and it is the wrong one to stand up: the corridor
         * here is geometry, with real depth and real foreshortening, and a
         * radial reparameterisation on top of it puts a second vanishing point
         * inside the first, where the sampling flattens and the wall goes to
         * mush. The cycler still brings it, which is exactly right — a second
         * tunnel opening inside the first for half a minute is an event, where a
         * permanent one is a soft grey disc in the middle of every frame.
         */
        // Modest, and the vault's, for the vault's reason: the tube's own
        // grazing falloff is already darkening the middle of the frame.
        vignette: 0.4,
      },
    },
  },
  {
    id: "drape",
    name: "Drape",
    blurb: "One page on a vast cloth, thrown into slow folds and curling past every edge.",
    overrides: {
      stageKind: "drape",
      // As long as the vault's, and for the same reason: the cloth is the frame,
      // there is nothing else in the picture to distract from it becoming a
      // different picture, so the change should be rare.
      layerLifetime: 82,
      crossfade: 0.2,
      layerLifetimeJitter: 0,
      tintAmount: 0.2,
      keyBalance: 0.8,
      stageScale: 1,
      // The highest in the engine. The cloth is full bleed and single-layered — one
      // page, one surface, no overlap anywhere — so the number that would wash out
      // a stack of quads is simply how bright the picture is here.
      stageOpacity: 0.74,
      // Held nearer the flat sheet. The deep curl is where it swings to; lived in,
      // it would put the viewer inside a tube of paper and lose the folds, which
      // are the subject.
      stageMorph: 0.3,
      stageMorphRate: 0.0028,
      // Wide. The folds only read as folds because the near crests foreshorten
      // hard against the far ones, and that is what field of view means.
      stageFov: 64,
      // Spent as a slow rock rather than a turn — see the note in the scene. A
      // plane rotated a quarter turn is edge-on, which is to say gone.
      stageSpin: 0.019,
      stageFlight: 0,
      stageSolids: 0,
      // On top of the scene's own standing folds. This is the knob that takes the
      // cloth from a sheet with a bow in it to one in a gale.
      stageDisplace: 0.3,
      // The one rate that matters here: how fast the folds travel across the cloth.
      // Slow enough to watch a crest cross the frame.
      stageDisplaceRate: 0.12,
      psychedelia: 0.18,
      cycleInterval: 22,
      post: {
        feedbackAmount: 0.2,
        feedbackScale: 1.005,
        chroma: 0.26,
        // Modest. The curl already darkens the edges of the frame by turning the
        // cloth away there; a strong vignette on top leaves the picture dim all
        // round its border.
        vignette: 0.4,
      },
    },
  },
  {
    id: "band",
    name: "Band",
    blurb: "A broad strip of comic wound on a trefoil knot, rolling as it travels.",
    overrides: {
      stageKind: "band",
      layerLifetime: 68,
      crossfade: 0.22,
      layerLifetimeJitter: 0,
      tintAmount: 0.26,
      keyBalance: 0.78,
      stageScale: 1,
      // Lower than the closed bodies', and the difference is the knot: a trefoil
      // crosses itself, so wherever the band passes in front of its own far side
      // the frame carries two thicknesses of it rather than one.
      // The lowest of the spatial presets, and the reason is the figure: a
      // trefoil crosses itself, and a strip this wide crosses itself several
      // passes deep wherever it does — so a pixel in the middle of the knot is
      // carrying three or four thicknesses of additive comic where every other
      // scene here carries exactly one.
      stageOpacity: 0.32,
      // Centred, so the strip runs the full distance in both directions — a ribbon
      // threading the figure at one end and a folded sheet of comic at the other.
      // This is the one preset whose morph is a change of *width*.
      stageMorph: 0.5,
      stageMorphRate: 0.003,
      stageFov: 60,
      // Slow, as everywhere on this path: a stretch of the band is a page and a
      // half of comic, and hurrying it past defeats the width it was given.
      stageSpin: 0.022,
      stageFlight: 0,
      // One, as the core the strip winds around — it occupies the middle of the
      // knot, which is the one part of the frame the band itself never reaches.
      stageSolids: 1,
      stageDisplace: 0.25,
      stageDisplaceRate: 0.16,
      psychedelia: 0.18,
      cycleInterval: 22,
      post: {
        // The heaviest of the four, and it is answering the one thing a knot
        // cannot fix about itself: a band is an open figure, so however wide the
        // strip gets there is space between its passes and space in the corners
        // of the frame. A long trail and a six-fold mirror put the figure's own
        // content in both, which is cheaper and better than winding the knot
        // tighter until it is a lumpy donut.
        feedbackAmount: 0.28,
        feedbackScale: 1.005,
        kaleido: 0.24,
        kaleidoSegments: 6,
        kaleidoSpin: 0.01,
        chroma: 0.28,
        vignette: 0.44,
      },
    },
  },
  {
    id: "shatter",
    name: "Shatter",
    blurb: "A globe of one page that opens along its seams, throws off shards, and closes.",
    overrides: {
      stageKind: "shatter",
      // Long enough that a page survives a full break and reassembly rather than
      // being replaced mid-flight, which is the one thing that would break the
      // reading that the shards and the body were ever one picture.
      layerLifetime: 76,
      crossfade: 0.2,
      layerLifetimeJitter: 0,
      tintAmount: 0.3,
      keyBalance: 0.82,
      stageScale: 1,
      // Under the sealed bodies' by a margin, because this one is not only a body:
      // at the open end of the morph there are four large shards adding over it,
      // and the shards are brightest exactly where they cross the globe.
      stageOpacity: 0.58,
      // Centred, so the break runs the full distance in both directions. This is
      // the one formation whose two ends are a *statement* — the page sealed and
      // the page in pieces — rather than two shapes.
      stageMorph: 0.5,
      stageMorphRate: 0.0026,
      // Part way. A shard has a legible face, so seeing it at an angle is
      // information rather than loss.
      stageBillboard: 0.55,
      stageBreathe: 0.1,
      stageFov: 66,
      stageSpin: 0.02,
      stageFlight: 0,
      stageSolids: 0,
      // The current the loose shards ride, on top of the scene's own standing one.
      stageSwirl: 0.2,
      stageDisplaceRate: 0.1,
      psychedelia: 0.25,
      cycleInterval: 20,
      post: {
        feedbackAmount: 0.34,
        feedbackScale: 1.006,
        chroma: 0.3,
        // Being energy-normalised, the bloom costs a highlight what it spreads
        // around it rather than adding to the frame — so it survives a scene whose
        // subject fills the middle of the picture, where anything that merely added
        // light would not.
        bloom: 0.2,
        bloomThreshold: 0.66,
        vignette: 0.42,
      },
    },
  },
  {
    id: "orrery",
    name: "Orrery",
    blurb: "One page cut into turning dials that keep falling back into line.",
    overrides: {
      layerCount: 1,
      layerLifetime: 48,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0.15,
      psychedelia: 0.22,
      cycleInterval: 26,
      post: {
        dials: 1,
        dialsCount: 5,
        dialsSwing: 1.3,
        // Whole again about every twenty-six seconds, so a page is seen put
        // together at least once in its life.
        dialsRate: 0.12,
        wake: 0.6,
        wakeSpread: 0.4,
        feedbackAmount: 0.3,
        feedbackScale: 1.003,
        feedbackRotate: 0,
        chroma: 0.25,
        vignette: 0.4,
      },
    },
  },
  {
    id: "cathedral",
    name: "Cathedral",
    blurb: "Stained glass: leaded panes drifting over the page, each holding a true piece of it.",
    overrides: {
      layerCount: 1,
      layerLifetime: 44,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0,
      psychedelia: 0.18,
      cycleInterval: 28,
      post: {
        glass: 1,
        glassScale: 2.6,
        glassSpread: 0.1,
        glassTint: 0.62,
        glassRate: 0.14,
        // Light through a window: the net falls on the page under the glass.
        caustics: 0.35,
        bloom: 0.3,
        bloomThreshold: 0.6,
        // The stain only takes light away. This gives the page some of it back.
        exposure: 1.15,
        feedbackAmount: 0.15,
        feedbackRotate: 0,
        chroma: 0.1,
        vignette: 0.45,
      },
    },
  },
  {
    id: "encore",
    name: "Encore",
    blurb: "The page holds still while its ink echoes away behind it in every colour.",
    overrides: {
      layerCount: 1,
      layerLifetime: 40,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0.1,
      psychedelia: 0.2,
      cycleInterval: 26,
      post: {
        echo: 1,
        echoDepth: 0.34,
        echoHues: 0.9,
        echoRate: 0.05,
        feedbackAmount: 0.25,
        feedbackScale: 1.004,
        chroma: 0.1,
        vignette: 0.35,
      },
    },
  },
  {
    id: "loom",
    name: "Loom",
    blurb: "The page woven from paper ribbons, with a slow wave pulling them out of line and back.",
    overrides: {
      layerCount: 1,
      layerLifetime: 44,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0.1,
      psychedelia: 0.18,
      cycleInterval: 27,
      post: {
        weave: 1,
        weaveCount: 7,
        weaveSlide: 0.085,
        weaveTint: 0.38,
        weaveRate: 0.3,
        exposure: 1.15,
        feedbackAmount: 0.15,
        feedbackRotate: 0,
        chroma: 0.12,
        vignette: 0.35,
      },
    },
  },
  {
    id: "diorama",
    name: "Diorama",
    blurb: "The page as a paper theatre: ink in front, colour behind, and a viewpoint that sways.",
    overrides: {
      layerCount: 1,
      layerLifetime: 44,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0,
      psychedelia: 0.18,
      cycleInterval: 27,
      post: {
        strata: 1,
        strataDepth: 0.055,
        strataHues: 0.8,
        strataTint: 0.55,
        strataRate: 0.3,
        exposure: 1.3,
        feedbackAmount: 0.12,
        feedbackRotate: 0,
        chroma: 0.08,
        vignette: 0.4,
      },
    },
  },
  {
    id: "flipside",
    name: "Flipside",
    blurb: "Waves of tiles turning over, with the same page in another colour on the back.",
    overrides: {
      layerCount: 1,
      layerLifetime: 40,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0.1,
      psychedelia: 0.18,
      cycleInterval: 27,
      post: {
        flip: 1,
        flipCount: 5,
        flipTint: 0.75,
        flipRate: 0.11,
        exposure: 1.1,
        feedbackAmount: 0.15,
        feedbackRotate: 0,
        chroma: 0.12,
        vignette: 0.35,
      },
    },
  },
  {
    id: "fillmore",
    name: "Fillmore",
    blurb: "A concert poster: bands of loud flat colour radiating from every figure on the page.",
    overrides: {
      layerCount: 1,
      layerLifetime: 38,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0,
      psychedelia: 0.2,
      cycleInterval: 27,
      post: {
        aura: 0.9,
        auraBands: 9,
        auraReach: 0.05,
        auraRate: 0.22,
        exposure: 1.2,
        feedbackAmount: 0.15,
        feedbackRotate: 0,
        vignette: 0.25,
      },
    },
  },
  {
    id: "multitude",
    name: "Multitude",
    blurb: "The page made of a crowd of copies of itself, and an endless fall into one of them.",
    overrides: {
      layerCount: 1,
      layerLifetime: 60,
      crossfade: 0.3,
      layerLifetimeJitter: 0.2,
      zoomAmount: 1.1,
      panAmount: 0.03,
      rotateAmount: 0,
      layerOpacity: 0.95,
      keyBalance: 0.9,
      tintAmount: 0.1,
      psychedelia: 0.15,
      cycleInterval: 27,
      post: {
        mosaic: 1,
        mosaicCount: 5,
        mosaicTint: 0.55,
        // A level every twenty seconds or so.
        mosaicRate: 0.05,
        exposure: 1.15,
        feedbackAmount: 0.12,
        feedbackRotate: 0,
        chroma: 0.08,
        vignette: 0.35,
      },
    },
  },
];

/** Dissolve leads the list and is what an unqualified launch runs. */
export const DEFAULT_PRESET_ID = "dissolve";

export function findPreset(id: string | null | undefined): VizPreset {
  return VIZ_PRESETS.find((preset) => preset.id === id) ?? VIZ_PRESETS[0];
}

export function presetConfig(id: string | null | undefined): VizConfig {
  const base = cloneConfig(DEFAULT_CONFIG);
  const { post, weights, ...rest } = findPreset(id).overrides;
  return {
    ...base,
    ...rest,
    post: { ...base.post, ...post },
    weights: { ...base.weights, ...weights },
  };
}

/**
 * Dissolve is now the default for everyone, and it is also the calm option, so
 * a reduced-motion preference is already satisfied. Pinned explicitly anyway:
 * if DEFAULT_PRESET_ID is ever pointed at something livelier, that must not
 * quietly become the reduced-motion default too (§7).
 */
export function initialPresetId(): string {
  return prefersReducedMotion() ? "dissolve" : DEFAULT_PRESET_ID;
}
