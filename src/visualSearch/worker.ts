/**
 * SigLIP's text tower, off the main thread.
 *
 * The panels were embedded by SigLIP's image tower in CI; this is the other
 * half of the same model, so a typed phrase lands in the same space. Only
 * the text half ever runs in the browser.
 *
 * transformers.js loads the tokenizer and the ONNX graph from the Hugging
 * Face CDN, and the ONNX runtime's WASM from jsDelivr, and keeps all of them
 * in the browser's Cache Storage, so the download happens once per device.
 *
 * The graph is the q4f16 export: 4-bit weights, half-precision activations,
 * 99 MB. Against the fp32 model on 30 test phrases its vectors kept a mean
 * cosine of 0.994 and 9.3 of each phrase's top ten panels. The int8 export
 * is bigger (111 MB) and did worse (0.967, 8.5 of ten).
 */
import type { WorkerRequest, WorkerResponse } from "./protocol";
import { MODEL_DTYPE, MODEL_ID } from "./protocol";

type Transformers = typeof import("@huggingface/transformers");
type Tokenizer = Awaited<ReturnType<Transformers["AutoTokenizer"]["from_pretrained"]>>;
type TextModel = Awaited<ReturnType<Transformers["SiglipTextModel"]["from_pretrained"]>>;

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
};

let loading: Promise<{ tokenizer: Tokenizer; model: TextModel }> | null = null;

/** Roughly the q4f16 graph, standing in for it until its own size arrives. */
const GRAPH_BYTES = 99e6;
/** How often the download's progress goes to the page, at most. */
const PROGRESS_INTERVAL_MS = 100;

/**
 * WebGPU when the adapter can do half-precision shaders, which q4f16 needs;
 * WASM otherwise. Phones without WebGPU land here too, at a few hundred ms a
 * query rather than tens.
 */
async function pickDevice(): Promise<"webgpu" | "wasm"> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  if (!gpu) return "wasm";
  try {
    const adapter = await gpu.requestAdapter();
    return adapter?.features.has("shader-f16") ? "webgpu" : "wasm";
  } catch {
    return "wasm";
  }
}

function load() {
  loading ??= (async () => {
    const T = await import("@huggingface/transformers");
    T.env.allowLocalModels = false;

    // Byte counts per file, summed: the tokenizer files are small and the
    // graph is nearly all of it. Files only report once they start, so until
    // the graph has said how big it is, its expected size stands in for it;
    // otherwise the tokenizer files alone read as 100% and the bar falls back
    // to zero when the graph begins.
    const files = new Map<string, { loaded: number; total: number }>();
    let sent = { loaded: 0, total: 0 };
    let sentAt = 0;
    const progress_callback = (info: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (info.status !== "progress" || !info.file || !info.total) return;
      files.set(info.file, { loaded: info.loaded ?? 0, total: info.total });
      let loaded = 0;
      let total = 0;
      let graphSeen = false;
      for (const [file, f] of files) {
        loaded += f.loaded;
        total += f.total;
        if (file.endsWith(".onnx")) graphSeen = true;
      }
      if (!graphSeen) total += GRAPH_BYTES;
      // Never backwards: the WASM fallback reads every file again from cache.
      if (loaded / total <= sent.loaded / (sent.total || 1)) return;
      // One event arrives per network chunk, thousands in all; a handful a
      // second is plenty for the bar, so long as each file's last one lands.
      const now = performance.now();
      if (now - sentAt < PROGRESS_INTERVAL_MS && (info.loaded ?? 0) < info.total) return;
      sentAt = now;
      sent = { loaded, total };
      scope.postMessage({ type: "progress", loaded, total });
    };

    const tokenizer = await T.AutoTokenizer.from_pretrained(MODEL_ID, { progress_callback });
    let device = await pickDevice();
    let model: TextModel;
    try {
      model = await T.SiglipTextModel.from_pretrained(MODEL_ID, { dtype: MODEL_DTYPE, device, progress_callback });
    } catch (error) {
      if (device === "wasm") throw error;
      device = "wasm";
      model = await T.SiglipTextModel.from_pretrained(MODEL_ID, { dtype: MODEL_DTYPE, device, progress_callback });
    }
    // One throwaway run, so the first real query isn't the one that pays for
    // compiling the shaders or warming the WASM.
    await model(tokenizer(["a comic panel"], { padding: "max_length", truncation: true }));
    scope.postMessage({ type: "ready", device });
    return { tokenizer, model };
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

async function embed(text: string): Promise<Float32Array> {
  const { tokenizer, model } = await load();
  // SigLIP was trained on text padded out to its full 64 tokens; padding
  // only to the phrase's own length gives quietly worse vectors.
  const inputs = tokenizer([text], { padding: "max_length", truncation: true });
  const { pooler_output } = await model(inputs);
  const vector = Float32Array.from(pooler_output.data as ArrayLike<number>);
  let norm = 0;
  for (const x of vector) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

scope.onmessage = (event) => {
  const request = event.data;
  if (request.type === "load") {
    load().catch((error) => scope.postMessage({ type: "error", error: message(error) }));
  } else {
    embed(request.text).then(
      (vector) => scope.postMessage({ type: "vector", id: request.id, vector }, [vector.buffer]),
      (error) => scope.postMessage({ type: "error", id: request.id, error: message(error) })
    );
  }
};
