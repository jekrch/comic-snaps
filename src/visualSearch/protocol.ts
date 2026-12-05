/** What the page and the visual-search worker say to each other. */

/** The ONNX export of the same SigLIP checkpoint `embeddings.json` came from. */
export const MODEL_ID = "Xenova/siglip-base-patch16-224";
export const MODEL_DTYPE = "q4f16";

/** What the consent note quotes: the 99 MB graph plus the ONNX runtime. */
export const DOWNLOAD_MB = 110;

export type WorkerRequest = { type: "load" } | { type: "embed"; id: number; text: string };

export type WorkerResponse =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; device: "webgpu" | "wasm" }
  | { type: "vector"; id: number; vector: Float32Array }
  | { type: "error"; id?: number; error: string };
