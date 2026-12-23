import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OGLRenderingContext } from "ogl";
import type { Panel } from "../../../types";

// The queue is what is under test, and it never touches the GPU.
vi.mock("ogl", () => ({ Texture: class {} }));

import { TexturePool } from "./TexturePool";

const panel = { id: "a", image: "images/a.jpg", width: 100, height: 100 } as Panel;

describe("TexturePool retries", () => {
  const fetchMock = vi.fn();
  /** Ask for the panel every 16ms, as the frame loop does. */
  const run = async (pool: TexturePool, ms: number) => {
    for (let t = 0; t < ms; t += 16) {
      pool.request(panel);
      await vi.advanceTimersByTimeAsync(16);
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const makePool = () => new TexturePool({} as OGLRenderingContext, 8, 1024);

  it("spaces attempts out instead of spending them on consecutive frames", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const pool = makePool();
    await run(pool, 500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await run(pool, 1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up on a panel that never loads", async () => {
    fetchMock.mockRejectedValue(new Error("missing"));
    const pool = makePool();
    await run(pool, 20000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("recovers a panel once the connection is back", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 100, height: 100, close() {} }));
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    fetchMock.mockResolvedValue({ ok: true, blob: async () => ({}) });
    const pool = makePool();
    await run(pool, 1500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(pool.pendingCount).toBe(1); // decoded, waiting for an upload
  });
});
