import type { Panel } from "../../../types";
import type { DeviceCaps, StageMode, VizConfig } from "../vizConfig";
import { deviceCaps, VIZ_MAX_SPEED, VIZ_MIN_SPEED } from "../vizConfig";
import { Director } from "./Director";
import { Rng } from "./rng";
import { WebGLBackend } from "./backends/WebGLBackend";
import { CssBackend } from "./backends/CssBackend";
import type { VizBackend, VizFrame } from "./types";
import { CAST_MAX } from "./cast";
import { FrameMeter } from "./pacing";
import type { AudioFrame, AudioReactor } from "./AudioReactor";
import type { AudioProbe } from "./audioTrace";

export type BackendKind = "webgl" | "css";

export interface EngineStats {
  fps: number;
  shards: number;
  resident: number;
  pending: number;
  scene: string;
  backend: BackendKind;
  /** Where the quality governor has settled the internal resolution. */
  renderScale: number;
  /** WebGL contexts the browser has taken away this run. Each one is a moment
   *  of black while the backend rebuilds and its panels decode again. */
  contextLosses: number;
  /** Composition clock, seconds since this engine was built. */
  clock: number;
  /** Engines built since the page loaded; this one's number. */
  build: number;
  /** Seconds since the page loaded. Back near zero means the page reloaded. */
  pageAge: number;
  /** Preimages into the Julia flight, 0..JULIA_WRAP. */
  juliaTravel: number;
  /** Recent events, newest last, each stamped with the run clock. */
  events: readonly string[];
}

/** Events kept for the debug readout. */
const EVENT_LOG_SIZE = 12;
/** A frame this much longer than the cap's interval is logged as a stall. */
const STALL_SECONDS = 0.15;

/** Counted per page load, so the debug readout can tell an engine rebuilt from
 *  the top (same page, higher number) from a reload (back to 1). */
let engineBuilds = 0;

interface BackendWithStats extends VizBackend {
  stats?: { resident: number; pending: number };
}

/** Returning to a hidden tab must not lurch the whole composition forward. */
const MAX_DT = 1 / 20;

/**
 * How long after a run starts — or after the governor last moved — before the
 * frame rate is worth believing, in real seconds.
 *
 * The opening seconds of a run are not representative of it: the shard and post
 * programs compile on the first frame, the spatial programs on the first
 * formation, and the first panels upload while all of that is happening. A
 * governor that sampled through any of it would read a stall as a device that
 * cannot keep up and cut the resolution of a run that was about to be fine.
 */
const GOVERNOR_GRACE = 2.5;
/** Seconds between governor decisions once it is past the grace period. */
const GOVERNOR_INTERVAL = 1;
/** Fraction of the target rate below which the governor gives up resolution. */
const GOVERNOR_DROP = 0.82;
/** And above which it starts taking it back. The gap between the two is what
 *  stops a device sitting exactly on the line from oscillating. */
const GOVERNOR_RAISE = 0.95;
/** Consecutive good samples before any is acted on. Asymmetric on purpose: a
 *  drop is a viewer watching a stutter now, a recovery can afford to be sure. */
const GOVERNOR_RAISE_SAMPLES = 4;
/** How far each step moves the scale. Down in bigger strides than up, so the
 *  governor reaches a rate that works quickly and creeps back rather than
 *  ping-ponging across the threshold it just crossed.
 *
 *  The up stride is no longer as small as it was, because the distance it has
 *  to cover no longer is either: mobile now opens well under its ceiling rather
 *  than at it, and at 0.05 a step — four confirming samples and a grace period
 *  apiece — a phone took most of a minute to arrive at a resolution it could
 *  have held from the start. The asymmetry that matters is kept. */
const GOVERNOR_STEP_DOWN = 0.12;
const GOVERNOR_STEP_UP = 0.08;
/**
 * After a drop, seconds before the governor may climb back above the scale it
 * dropped to, doubling each time a climb fails, up to the maximum.
 *
 * Without it the governor oscillated on any device that holds its rate at one
 * scale and not at the next: four good samples, up a step, the rate falls, down
 * a step, and again eight seconds later, for the whole run. Fractal mode on a
 * phone did exactly that. Each step reallocates every internal target and is
 * a visible hitch, so a run that settles should stay settled. The hold expires
 * rather than lasting the whole run because the drop may have been a heavy
 * effect passing through, or a phone that has since cooled.
 */
const GOVERNOR_HOLD = 45;
const GOVERNOR_HOLD_MAX = 600;
/** A drop this soon after a climb is that climb failing. */
const GOVERNOR_FAILED_CLIMB = 20;

/**
 * What the frame is actually putting on screen, for the debug readout. Shards on
 * the flat path; on a spatial one the quads of every slot carrying something.
 *
 * A shell scene has no quads at all — its surface is one tube per resident panel —
 * so it counts the surfaces instead. Either way the number answers "how many
 * separate things is the frame made of", which since the formations were thinned
 * out is the number worth watching.
 */
function drawCount(frame: VizFrame): number {
  const stage = frame.stage;
  if (!stage) return frame.shards.length;
  let count = 0;
  for (let i = 0; i < stage.slots.length; i++) {
    if (stage.slots[i].opacity <= 0.002) continue;
    count += stage.shell ? 1 : stage.layout.slots[i]?.count ?? 0;
  }
  return count;
}

/**
 * Owns the clock, the surface, and the backend. The director is deliberately
 * renderer-agnostic — it emits a declarative frame that either backend can
 * consume — so the fallback path shares all of the choreography.
 */
export class VizEngine {
  private readonly container: HTMLElement;
  /**
   * The window the container lives in, which is not necessarily the window this
   * code is running in: the run can be portalled into a second window on
   * another display (see `useShowWindow`). Everything tied to a surface — the
   * frame clock, the elements, the size observer — is taken from here rather
   * than from the globals, so the run is paced by the display it is actually on
   * and stops when *that* window is hidden rather than when this one is.
   */
  private readonly view: Window;
  /** Held by reference: the overlay mutates it in place, so a speed change
   *  takes effect on the next frame without touching the engine. */
  private config: VizConfig;
  private canvas: HTMLCanvasElement | null = null;
  private backend: BackendWithStats | null = null;
  private backendKind: BackendKind = "webgl";
  private readonly director: Director;
  private resizeObserver: ResizeObserver | null = null;
  /**
   * The container has moved since the surface was last sized. Applied by the
   * next frame rather than by the observer — see `observeSize`.
   */
  private sizeDirty = false;
  private contextLosses = 0;
  private readonly build = ++engineBuilds;
  /** What the debug readout's event log has seen — see `watch`. */
  private readonly events: string[] = [];
  private seenEffects = new Set<string>();
  private seenTravel = -1;
  private seenSpawns = 0;
  private frameHandle = 0;
  private lastFrameTime = 0;
  private clock = 0;
  private running = false;
  private disposed = false;
  /** Smoothed frame interval, for the debug readout only. */
  private interval = 1 / 60;
  /** What the governor decides on: the last window's rate, measured whole. */
  private readonly meter = new FrameMeter();
  private lastShardCount = 0;
  private castIds: string[] = [];
  private nextFeatureCheck = 0;
  private readonly caps: DeviceCaps;
  /** Live internal resolution, moved by `governQuality`. */
  private renderScale: number;
  /** Wall-clock seconds, of the same origin as `lastFrameTime`. */
  private governorNext = 0;
  private governorGood = 0;
  /** Scale the governor may not climb above until `climbCapUntil` — see
   *  GOVERNOR_HOLD. Kept across a pause: it is about the device, not the run. */
  private governorPinned = false;
  private climbCap = Infinity;
  private climbCapUntil = 0;
  private climbHold = GOVERNOR_HOLD;
  private lastClimb = -Infinity;
  /** Whether the last frame drew the Julia set: see `governQuality`. */
  private fractal = false;
  /** Real time of the last *drawn* frame, for the pacing cap. Separate from
   *  `lastFrameTime`, which a skipped frame deliberately does not advance. */
  private lastDrawTime = 0;
  /**
   * Live audio, or null when the run is not listening.
   *
   * Owned by the overlay rather than by this object, and handed in. An
   * `AudioContext` produces numbers rather than pixels, so it has no reason to
   * belong to the document the canvas is in — and this engine is rebuilt every
   * time the run changes windows, which would otherwise mean re-prompting for a
   * microphone on every `w` keypress.
   */
  private reactor: AudioReactor | null = null;
  /** Waiting on the next drawn frame. See `captureStill`. */
  private stillWaiting: ((blob: Blob | null) => void)[] = [];
  private stillMaxEdge = 2200;
  /** True when the capture is what restarted a paused run, and has to stop it. */
  private stillResumed = false;

  /** Fired when the panels carrying the frame change — most prominent first,
   *  for the credit line and the stack behind it. */
  onCast: ((panels: Panel[]) => void) | null = null;
  onBackend: ((kind: BackendKind) => void) | null = null;

  constructor(
    container: HTMLElement,
    panels: Panel[],
    config: VizConfig,
    seed: number,
    forceCss = false
  ) {
    this.container = container;
    this.view = container.ownerDocument.defaultView ?? window;
    this.config = config;
    this.caps = deviceCaps(this.view);
    this.renderScale = this.caps.renderScale;
    // `?vizres=1.1` pins the internal resolution and turns the governor off — a
    // debugging switch for telling the governor's steps apart from anything
    // else that happens around them.
    const pinned = Number(new URLSearchParams(this.view.location.search).get("vizres"));
    if (pinned > 0) {
      this.renderScale = Math.min(this.caps.maxRenderScale, Math.max(0.25, pinned));
      this.governorPinned = true;
    }
    this.director = new Director(panels, config, new Rng(seed), this.caps);
    // Read through `this.backend` rather than bound to one, since a lost context
    // replaces it — and false while there is none, which is the honest answer:
    // a director mid-rebuild has nothing that can draw.
    this.director.setDrawableProbe((panelId) => this.backend?.isReady(panelId) ?? false);
    this.createBackend(forceCss);
    this.observeSize();
  }

  private createBackend(forceCss: boolean): void {
    const caps = this.caps;
    if (!forceCss) {
      try {
        const canvas = this.container.ownerDocument.createElement("canvas");
        canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
        this.container.appendChild(canvas);
        canvas.addEventListener("webglcontextlost", this.handleContextLost);
        this.canvas = canvas;
        const backend = new WebGLBackend(canvas, caps);
        this.backend = backend;
        // A backend rebuilt after a lost context comes up at the device
        // ceiling. Handing it back the scale the governor had already settled
        // on means the run does not have to relearn the device — and a context
        // lost under memory pressure is precisely the moment not to go back to
        // asking for the most.
        backend.setRenderScale(this.renderScale);
        this.setBackendKind("webgl");
        return;
      } catch {
        this.canvas?.remove();
        this.canvas = null;
      }
    }
    this.backend = new CssBackend(this.container);
    this.setBackendKind("css");
  }

  /**
   * Only the WebGL backend can draw a formation — the fallback positions
   * `<img>` elements, which have no camera and no depth — so a spatial preset
   * degrades to the drift stack there. The director is told rather than the
   * backend left to ignore it, because the choice changes how many panels the
   * run keeps resident and which one the credit line names.
   */
  private setBackendKind(kind: BackendKind): void {
    this.backendKind = kind;
    this.director.setSpatialSupported(kind === "webgl");
    this.onBackend?.(kind);
  }

  private handleContextLost = (event: Event): void => {
    // Preventing the default is what makes a restore possible at all.
    event.preventDefault();
    this.contextLosses++;
    this.log("context lost");
    console.warn("viz: WebGL context lost, rebuilding");
    // Only a run that was drawing comes back drawing. A paused run, or one
    // already stopped behind the page break on its way out, stays as it was.
    const wasRunning = this.running;
    this.stop();
    this.teardownBackend();
    if (this.disposed) return;
    // Come back on a fresh canvas rather than waiting on a restore that iOS
    // often never delivers.
    this.view.setTimeout(() => {
      if (this.disposed) return;
      this.createBackend(false);
      this.applySize();
      if (wasRunning) this.start();
    }, 250);
  };

  private observeSize(): void {
    // The container's own realm, so a surface in another window is measured by
    // the observer that runs with that window's rendering rather than ours.
    const Observer =
      (this.view as Partial<Window & typeof globalThis>).ResizeObserver ?? ResizeObserver;
    //
    // The observer only marks the size stale; the frame loop applies it. Resizing
    // the canvas resets its drawing buffer to black, and observer callbacks run
    // after the frame callbacks in the same rendering update — so a resize made
    // here was a black frame on screen every time, with nothing scheduled to
    // draw over it before the compositor took it. Applied at the top of the next
    // frame, the buffer is reallocated and drawn into in the same task. What it
    // costs is one frame of the old buffer stretched to the new box, which
    // under everything the post chain does to it is not something anyone sees.
    const observer = new Observer(() => {
      this.sizeDirty = true;
    });
    observer.observe(this.container);
    this.resizeObserver = observer;
    this.applySize();
  }

  private applySize(): void {
    this.sizeDirty = false;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.backend?.resize(width, height, 1);
    this.director.setAspect(width / height);
  }

  setConfig(config: VizConfig): void {
    this.config = config;
    this.director.setConfig(config);
  }

  /**
   * Tell the run which path a switch is heading for, at the moment the reader
   * asks rather than when the config ramp delivers it — see
   * `Director.expectStage`. Purely a prefetch hint: nothing is drawn from it.
   */
  expectStage(kind: StageMode): void {
    this.director.expectStage(kind);
  }

  /**
   * Lock the run onto one panel, or let it run on. Held, every layer born from
   * here carries the same panel: the composition keeps moving, the imagery
   * stays put. See `Director.setFocus`.
   */
  setFocus(panel: Panel | null): void {
    this.director.setFocus(panel);
    // The cast is sampled once a clock second, which is fine for a run that
    // turns over on its own and far too slow to be the answer to a keypress.
    this.nextFeatureCheck = 0;
  }

  /** The panel the run would bring up next, for a step past the newest one seen. */
  nextPanel(): Panel | null {
    return this.director.nextPick();
  }

  /**
   * Cross the frame over onto one panel without locking the run to it — what a
   * step back does on a free-running composition. See `Director.turnTo`.
   */
  turnTo(panel: Panel): void {
    this.director.turnTo(panel);
    // Same reason as `setFocus`: a once-a-second cast sample is far too slow to
    // be the credit line's answer to a keypress.
    this.nextFeatureCheck = 0;
  }

  /** A step forward on a free-running composition: cross to the run's own next
   *  choice. See `Director.stepForward`. */
  stepForward(): Panel | null {
    const panel = this.director.stepForward();
    if (panel) this.nextFeatureCheck = 0;
    return panel;
  }

  /** Retire the effects that are running and bring the cycler's next draw in
   *  now. No cast invalidation: this changes the treatment, not the panel, so
   *  the credit line is still describing the right thing. See
   *  `Director.nextEffect`. */
  nextEffect(): void {
    this.director.nextEffect();
  }

  /** Attach the run to a listener, or detach it. Re-attached after every
   *  rebuild, since the reactor outlives this object. */
  setAudioReactor(reactor: AudioReactor | null): void {
    this.reactor = reactor;
  }

  /** The last analysed frame, for the tuning panel's meters. Null while the
   *  run is not listening — which is the default and the common case. */
  get audio(): AudioFrame | null {
    return this.reactor?.active ? this.reactor.frame : null;
  }

  /**
   * Attach the reach readout, or detach it. Re-attached after every rebuild,
   * since the panel that owns it outlives this object the way the reactor does.
   */
  setAudioProbe(probe: AudioProbe | null): void {
    this.director.setAudioProbe(probe);
  }

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.lastFrameTime = 0;
    this.lastDrawTime = 0;
    // Nothing measured across a stop is worth carrying over it: a paused run,
    // a backgrounded tab and a still capture all read as a stalled frame rate.
    this.governorNext = 0;
    this.governorGood = 0;
    this.meter.reset();
    this.frameHandle = this.view.requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.frameHandle) this.view.cancelAnimationFrame(this.frameHandle);
    this.frameHandle = 0;
  }

  private tick = (now: number): void => {
    if (!this.running || this.disposed || !this.backend) return;
    this.frameHandle = this.view.requestAnimationFrame(this.tick);

    const seconds = now / 1000;
    if (!this.shouldDraw(seconds)) return;
    // Here and nowhere else mid-run, so the reset it does to the canvas is drawn
    // over before the frame is presented — see `observeSize`.
    if (this.sizeDirty) {
      this.applySize();
      this.log(`resize ${this.container.clientWidth}x${this.container.clientHeight}`);
    }

    const raw = this.lastFrameTime === 0 ? 1 / 60 : seconds - this.lastFrameTime;
    if (this.lastFrameTime !== 0 && raw > STALL_SECONDS) this.log(`stall ${raw.toFixed(2)}s`);
    this.lastFrameTime = seconds;
    const dt = Math.min(Math.max(raw, 0), MAX_DT);
    // The clock is the only thing the speed control touches. Everything
    // downstream reads clock seconds, so nothing else has to know about it —
    // and because it scales the rate rather than the absolute time, shards
    // already in flight carry on from where they are instead of jumping.
    // `dt` stays real: the safety governor's limits are wall-clock limits.
    this.clock += dt * this.timeScale;

    // Smoothed, so the debug readout is legible rather than a strobe. The
    // interval and not its reciprocal, which over-reads when frames are uneven.
    if (raw > 0) this.interval += (raw - this.interval) * 0.08;
    this.governQuality(seconds, raw);

    // Pulled here rather than pushed on a timer of its own, so the analysis
    // advances on exactly the frames the composition is drawn on. `dt` and not
    // the clock: the music does not follow the speed control.
    // Set per frame rather than on `setConfig`: the reactor outlives the engine
    // across a backend rebuild, so a value pushed once could be lost, and it is
    // a scalar assignment on a path that is already doing an FFT.
    this.reactor?.setLatency(this.config.audioLatency / 1000);
    this.director.setAudioFrame(this.reactor?.active ? this.reactor.sample(dt) : null);

    this.backend.requestPanels(this.director.prefetch());

    const frame = this.director.update(this.clock, dt);
    this.lastShardCount = drawCount(frame);
    this.fractal = frame.post.julia > 0;
    this.backend.render(frame);
    this.watch();

    // Read straight off the back of the draw, in the same task: the drawing
    // buffer is not preserved — asking for it would cost every frame of the run
    // a copy — so it is only readable before the compositor takes it away.
    if (this.stillWaiting.length > 0) this.takeStill();

    if (this.clock >= this.nextFeatureCheck) {
      this.nextFeatureCheck = this.clock + 1;
      // The order the stack is already showing is handed back in, so a sample
      // that finds the same panels at the same weights leaves them where they
      // are rather than re-sorting them under the reader's eye.
      const cast = this.director.cast(this.clock, CAST_MAX, this.castIds);
      const ids = cast.map((panel) => panel.id);
      if (ids.length !== this.castIds.length || ids.some((id, i) => id !== this.castIds[i])) {
        this.castIds = ids;
        this.onCast?.(cast);
      }
    }
  };

  /**
   * Frame pacing. See `DeviceCaps.maxFps`.
   *
   * A skipped frame leaves `lastFrameTime` alone, so the composition clock
   * advances by the interval that actually elapsed rather than losing the time
   * the skip covered — the run is drawn less often, not run slower.
   *
   * The 0.9 slack is what keeps a 60fps cap from halving itself on a 60Hz
   * display: callbacks arrive a fraction under the nominal interval often
   * enough that an exact comparison would reject every other one.
   */
  private shouldDraw(seconds: number): boolean {
    const maxFps = this.caps.maxFps;
    if (maxFps <= 0) return true;
    if (this.lastDrawTime === 0) {
      this.lastDrawTime = seconds;
      return true;
    }
    if (seconds - this.lastDrawTime < (1 / maxFps) * 0.9) return false;
    this.lastDrawTime = seconds;
    return true;
  }

  /**
   * Trade internal resolution for frame time, in both directions.
   *
   * The post chain is one long fragment program run over every pixel of the
   * frame, so resolution is the one parameter that buys frame time roughly in
   * proportion to itself — and the only one that can be moved without changing
   * what the composition *is*. Cutting effects, panels or motion to hit a rate
   * would make a phone show a different piece; cutting resolution makes it show
   * the same piece a little softer, under a filter chain that is already
   * screening and smearing it.
   *
   * Which also makes this the answer to thermal throttling rather than just to
   * slow devices: an iPhone that has been running the visualiser for five
   * minutes is not the device that started it, and a fixed scale chosen for
   * either one is wrong for the other.
   */
  private governQuality(seconds: number, interval: number): void {
    if (!this.backend?.setRenderScale || this.governorPinned) return;
    if (this.governorNext === 0) {
      this.governorNext = seconds + GOVERNOR_GRACE;
      return;
    }
    // Only the last interval before a decision is measured, so the frames inside
    // a grace period never reach it.
    if (seconds > this.governorNext - GOVERNOR_INTERVAL) this.meter.add(interval);
    if (seconds < this.governorNext) return;
    this.governorNext = seconds + GOVERNOR_INTERVAL;
    const fps = this.meter.take();
    if (fps === null) return;

    const target = this.caps.maxFps > 0 ? this.caps.maxFps : 60;
    const floor = this.caps.minRenderScale;
    const ceiling = this.caps.maxRenderScale;

    if (fps < target * GOVERNOR_DROP && this.renderScale > floor) {
      this.governorGood = 0;
      const next = Math.max(floor, this.renderScale - GOVERNOR_STEP_DOWN);
      const failedClimb = seconds - this.lastClimb < GOVERNOR_FAILED_CLIMB;
      this.climbHold = failedClimb
        ? Math.min(GOVERNOR_HOLD_MAX, this.climbHold * 2)
        : GOVERNOR_HOLD;
      this.climbCap = next;
      this.climbCapUntil = seconds + this.climbHold;
      this.setRenderScale(next, fps);
      return;
    }

    // Never up while the fractal is on screen. Its filaments are finer than a
    // pixel, so a new resolution resolves them differently and the figure jumps
    // by more than several frames of its own motion. A drop is still worth that,
    // since the alternative is a stutter; a sharper picture is not.
    if (this.fractal) {
      this.governorGood = 0;
      return;
    }

    const cap = seconds < this.climbCapUntil ? Math.min(ceiling, this.climbCap) : ceiling;
    if (fps > target * GOVERNOR_RAISE && this.renderScale < cap - 1e-4) {
      if (++this.governorGood < GOVERNOR_RAISE_SAMPLES) return;
      this.governorGood = 0;
      this.lastClimb = seconds;
      this.setRenderScale(Math.min(cap, this.renderScale + GOVERNOR_STEP_UP), fps);
      return;
    }

    this.governorGood = 0;
  }

  private setRenderScale(scale: number, fps: number): void {
    this.log(`res ${(this.renderScale * 100).toFixed(0)}→${(scale * 100).toFixed(0)}% @${fps.toFixed(0)}fps`);
    this.renderScale = scale;
    this.backend?.setRenderScale?.(scale);
    // The step itself reallocates every target, which is a stall — and one that
    // would otherwise be the next sample's evidence that the device is still
    // too slow. Sit out a grace period rather than reading our own cost back.
    this.governorNext += GOVERNOR_GRACE - GOVERNOR_INTERVAL;
  }

  /**
   * A still of the frame currently on screen, for the page break to cut apart
   * on the way out. Null on the fallback backend, which has no canvas to read —
   * the break plays on plain black there.
   *
   * Resolved from inside the frame loop rather than here, because the pixels
   * only exist for the length of the task that drew them.
   */
  captureStill(maxEdge = 2200): Promise<Blob | null> {
    if (this.disposed || !this.canvas || this.backendKind !== "webgl") {
      return Promise.resolve(null);
    }
    this.stillMaxEdge = maxEdge;
    return new Promise<Blob | null>((resolve) => {
      this.stillWaiting.push(resolve);
      // A paused run is not drawing, so there would be nothing in the buffer to
      // read. One frame puts something there and leaves it paused.
      if (!this.running) {
        this.start();
        this.stillResumed = true;
      }
    });
  }

  private takeStill(): void {
    const waiting = this.stillWaiting.splice(0);
    if (this.stillResumed) {
      this.stillResumed = false;
      this.stop();
    }

    const canvas = this.canvas;
    if (!canvas || canvas.width < 1 || canvas.height < 1) {
      waiting.forEach((resolve) => resolve(null));
      return;
    }

    // Copied down to a flat 2D canvas first: the encode is the expensive half,
    // and the still is about to be flown off the screen in pieces.
    //
    // Deliberately *this* document rather than the surface's. When the run is
    // being shown in a second window, that window is about to close and the
    // still is what the page it was driven from breaks apart — so the blob has
    // to belong to the document that will still be there to look at it.
    const shrink = Math.min(1, this.stillMaxEdge / Math.max(canvas.width, canvas.height));
    const still = document.createElement("canvas");
    still.width = Math.max(1, Math.round(canvas.width * shrink));
    still.height = Math.max(1, Math.round(canvas.height * shrink));
    const ctx = still.getContext("2d");
    if (!ctx) {
      waiting.forEach((resolve) => resolve(null));
      return;
    }
    ctx.drawImage(canvas, 0, 0, still.width, still.height);
    still.toBlob(
      (blob) => {
        // A canvas's backing store is only released when the element is
        // collected, and on iOS canvas memory is a budget of its own — so the
        // still's ten-odd megabytes are given back as soon as the encode is done
        // rather than whenever the collector gets round to it.
        still.width = 0;
        still.height = 0;
        waiting.forEach((resolve) => resolve(blob));
      },
      "image/jpeg",
      0.9
    );
  }

  /** Clamped here as well as in the UI, so a hand-written config cannot push
   *  the clock past the rate the safety floors were sized for. */
  private get timeScale(): number {
    const speed = this.config.speed;
    if (!Number.isFinite(speed)) return 1;
    return Math.min(VIZ_MAX_SPEED, Math.max(VIZ_MIN_SPEED, speed));
  }

  get stats(): EngineStats {
    const backendStats = this.backend?.stats ?? { resident: 0, pending: 0 };
    return {
      fps: 1 / this.interval,
      shards: this.lastShardCount,
      resident: backendStats.resident,
      pending: backendStats.pending,
      scene: this.director.sceneName,
      backend: this.backendKind,
      renderScale: this.renderScale,
      contextLosses: this.contextLosses,
      clock: this.clock,
      build: this.build,
      pageAge: performance.now() / 1000,
      juliaTravel: this.director.juliaTravel,
      events: this.events,
    };
  }

  private log(text: string): void {
    this.events.push(`${this.clock.toFixed(1)} ${text}`);
    if (this.events.length > EVENT_LOG_SIZE) this.events.shift();
  }

  /**
   * Diff the state the debug readout cares about against the last frame and log
   * what changed. A handful of comparisons a frame; the set is rebuilt only
   * when the effect list actually differs.
   */
  private watch(): void {
    const ids = this.director.effectIds;
    let changed = ids.length !== this.seenEffects.size;
    for (const id of ids) {
      if (!this.seenEffects.has(id)) {
        this.log(`+${id}`);
        changed = true;
      }
    }
    if (changed) {
      const now = new Set(ids);
      for (const id of this.seenEffects) if (!now.has(id)) this.log(`-${id}`);
      this.seenEffects = now;
    }

    const travel = this.director.juliaTravel;
    if (this.seenTravel >= 0 && Math.abs(travel - this.seenTravel) > 1) {
      this.log(`flight ${this.seenTravel.toFixed(2)}→${travel.toFixed(2)}`);
    }
    this.seenTravel = travel;

    const spawns = this.director.layersSpawned;
    if (spawns !== this.seenSpawns) {
      this.log("new layer");
      this.seenSpawns = spawns;
    }
  }

  get usablePanelCount(): number {
    return this.director.panelCount;
  }

  private teardownBackend(): void {
    // The listener goes first: the backend's dispose loses its own context on
    // purpose, and that is not a loss to recover from.
    this.canvas?.removeEventListener("webglcontextlost", this.handleContextLost);
    this.backend?.dispose();
    this.backend = null;
    if (this.canvas) {
      // Zeroed after the context is gone, which releases the drawing buffer now
      // rather than when the element is collected. On iOS a lost context keeps
      // its storage until then, and every run — and every context loss within
      // one — leaves a canvas behind for the collector, which is memory the wall
      // is still paying for after the run has closed.
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas.remove();
    }
    this.canvas = null;
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    // Anything waiting on a frame that will now never be drawn.
    this.stillWaiting.splice(0).forEach((resolve) => resolve(null));
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.teardownBackend();
  }
}
