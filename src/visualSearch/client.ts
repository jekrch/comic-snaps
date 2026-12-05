/**
 * Visual search on the page's side: the opt-in, the worker, and the scores.
 *
 * Off until a reader turns it on, because turning it on downloads the model
 * (DOWNLOAD_MB). The choice is kept per device in localStorage:
 *
 * - no entry: never asked. The toggle asks first, naming the size.
 * - "on": switched on; the model loads the first time it's needed.
 * - "off": said yes once, then switched it off. Switching back doesn't ask
 *   again, since the model is most likely still in the browser's cache.
 *
 * It isn't put in the URL. A link carries the query, and each reader's own
 * setting decides whether it's read as words or as a description.
 *
 * The store is a plain module singleton with `subscribe` / `getState`, read
 * through `useSyncExternalStore` (see useVisualSearch), so the two search
 * boxes and the gallery all see one state.
 */
import { loadEmbeddings } from "../utils/sorting";
import type { WorkerRequest, WorkerResponse } from "./protocol";
import { normalizeQuery, scoreVisualMatches, type VisualScores } from "./scoring";

const STORAGE_KEY = "comic-snaps:visual-search";

export type VisualSearchStatus = "idle" | "loading" | "ready" | "error";

export interface VisualSearchState {
  /** Switched on, on this device. */
  enabled: boolean;
  /** Said yes to the download at some point, on this device. */
  consented: boolean;
  /** A toggle was pressed before consent; the note is asking. */
  asking: boolean;
  status: VisualSearchStatus;
  /** Bytes, while the model downloads; null once it's loaded or from cache. */
  progress: { loaded: number; total: number } | null;
  device: "webgpu" | "wasm" | null;
  error: string | null;
  /** Bumped whenever a query's scores land, so memos keyed on it recompute. */
  version: number;
}

function readStored(): "on" | "off" | null {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === "on" || v === "off" ? v : null;
  } catch {
    return null;
  }
}

function writeStored(value: "on" | "off") {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Private mode and the like: the choice lasts for this visit only.
  }
}

const stored = typeof window === "undefined" ? null : readStored();

let state: VisualSearchState = {
  enabled: stored === "on",
  consented: stored !== null,
  asking: false,
  status: "idle",
  progress: null,
  device: null,
  error: null,
  version: 0,
};

const listeners = new Set<() => void>();

function set(patch: Partial<VisualSearchState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState(): VisualSearchState {
  return state;
}

// --- The worker ---------------------------------------------------------------

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, { resolve: (v: Float32Array) => void; reject: (e: Error) => void }>();
let readyWaiters: { resolve: () => void; reject: (e: Error) => void }[] = [];

function failAll(error: Error) {
  for (const p of pending.values()) p.reject(error);
  pending.clear();
  for (const w of readyWaiters) w.reject(error);
  readyWaiters = [];
}

function spawn(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;
    switch (msg.type) {
      case "progress":
        set({ progress: { loaded: msg.loaded, total: msg.total } });
        break;
      case "ready":
        set({ status: "ready", device: msg.device, progress: null, error: null });
        for (const w of readyWaiters) w.resolve();
        readyWaiters = [];
        break;
      case "vector":
        pending.get(msg.id)?.resolve(msg.vector);
        pending.delete(msg.id);
        break;
      case "error": {
        const error = new Error(msg.error);
        if (msg.id === undefined) {
          set({ status: "error", error: msg.error, progress: null });
          failAll(error);
        } else {
          pending.get(msg.id)?.reject(error);
          pending.delete(msg.id);
        }
        break;
      }
    }
  };
  worker.onerror = (event) => {
    const message = event.message || "The visual search worker stopped.";
    set({ status: "error", error: message, progress: null });
    failAll(new Error(message));
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function post(request: WorkerRequest) {
  spawn().postMessage(request);
}

/** Starts loading the model, if it's switched on and not loaded or loading. */
export function warmUp(): void {
  if (!state.enabled || state.status === "loading" || state.status === "ready") return;
  set({ status: "loading", error: null });
  post({ type: "load" });
}

function whenReady(): Promise<void> {
  if (state.status === "ready") return Promise.resolve();
  warmUp();
  return new Promise((resolve, reject) => readyWaiters.push({ resolve, reject }));
}

// --- The opt-in -------------------------------------------------------------------

/** The toggle in either search box. Asks first if this device never has. */
export function toggle(): void {
  if (state.enabled) {
    writeStored("off");
    set({ enabled: false, asking: false });
    return;
  }
  if (!state.consented) {
    set({ asking: !state.asking });
    return;
  }
  writeStored("on");
  set({ enabled: true, asking: false });
  warmUp();
}

/** "Download and turn on", from the note. */
export function accept(): void {
  writeStored("on");
  set({ enabled: true, consented: true, asking: false });
  warmUp();
}

/** "Not now", from the note: nothing is stored, so the next press asks again. */
export function decline(): void {
  set({ asking: false });
}

/** "Try again", after a failed load. */
export function retry(): void {
  if (state.status !== "error") return;
  // Queries that failed only because the model wasn't there get another go.
  for (const [key, scores] of scoreCache) if (scores === null) scoreCache.delete(key);
  set({ status: "idle" });
  warmUp();
}

// --- Scores ---------------------------------------------------------------------

/** Per normalized query: its scores, or null when it couldn't be scored. */
const scoreCache = new Map<string, VisualScores | null>();
const inFlight = new Map<string, Promise<VisualScores | null>>();
const MAX_CACHED = 64;

/**
 * A query's scores if they're in hand: the map, or null if scoring failed
 * (search falls back to text), or undefined if not yet scored. Only answers
 * while the model is ready; before that every query is plain text.
 */
export function peekScores(query: string): VisualScores | null | undefined {
  if (!state.enabled || state.status !== "ready") return undefined;
  const key = normalizeQuery(query);
  if (!key) return undefined;
  return scoreCache.get(key);
}

/** Visual search is on and ready, and this query hasn't been scored yet. */
export function needsScoring(query: string): boolean {
  if (!state.enabled || state.status !== "ready") return false;
  const key = normalizeQuery(query);
  return key !== "" && !scoreCache.has(key);
}

/**
 * Scores a query: embeds it in the worker, then ranks the gallery's SigLIP
 * vectors against it. Resolves to null rather than throwing, so a failed
 * query reads as text search.
 */
export function fetchScores(query: string): Promise<VisualScores | null> {
  const key = normalizeQuery(query);
  if (!key) return Promise.resolve(null);
  if (scoreCache.has(key)) return Promise.resolve(scoreCache.get(key)!);
  const existing = inFlight.get(key);
  if (existing) return existing;

  const job = (async () => {
    try {
      const [, embeddings] = await Promise.all([whenReady(), loadEmbeddings("embedding-siglip")]);
      const vector = await new Promise<Float32Array>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        post({ type: "embed", id, text: key });
      });
      return scoreVisualMatches(vector, embeddings);
    } catch (error) {
      console.warn("Visual search couldn't score", JSON.stringify(key), error);
      return null;
    }
  })();
  inFlight.set(key, job);
  void job.then((scores) => {
    inFlight.delete(key);
    if (scoreCache.size >= MAX_CACHED) scoreCache.delete(scoreCache.keys().next().value!);
    scoreCache.set(key, scores);
    set({ version: state.version + 1 });
  });
  return job;
}
