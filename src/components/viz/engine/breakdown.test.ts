import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioReactor } from "./AudioReactor";

const RATE = 48000;
const DT = 1 / 60;

/** A platform whose spectrum is written by the test: a kick twice a second in
 *  the low bins while `bass` is on, and a steady pad above it throughout. */
async function rig() {
  let time = 0;
  let bass = true;
  const level = (bin: number) => {
    const hz = (bin * RATE) / 2048;
    if (hz > 6000) return -100;
    if (hz > 250) return -45;
    return bass ? -20 - 60 * (time % 0.5) : -75;
  };
  const analyser = {
    fftSize: 2048, frequencyBinCount: 1024, smoothingTimeConstant: 0,
    minDecibels: -100, maxDecibels: -30, connect() {}, disconnect() {},
    getFloatTimeDomainData: (out: Float32Array) => out.fill(0.1),
    getByteTimeDomainData: (out: Uint8Array) => out.fill(140),
    getFloatFrequencyData: (out: Float32Array) => out.forEach((_, i) => (out[i] = level(i))),
    getByteFrequencyData: (out: Uint8Array) =>
      out.forEach((_, i) => (out[i] = Math.max(0, Math.min(255, (255 * (level(i) + 100)) / 70)))),
  };
  const node = { connect() {}, disconnect() {} };
  const context = {
    sampleRate: RATE, state: "running", get currentTime() { return time; },
    createAnalyser: () => analyser, createMediaStreamSource: () => node,
    resume: async () => {}, close: async () => {},
  };
  const track = { addEventListener() {}, stop() {}, kind: "audio" };
  const stream = { getAudioTracks: () => [track], getVideoTracks: () => [], getTracks: () => [track] };
  vi.stubGlobal("window", { AudioContext: function () { return context; } });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => stream } });
  const reactor = new AudioReactor();
  await reactor.start("mic");
  const play = (seconds: number, withBass: boolean) => {
    bass = withBass;
    let broken = 0;
    let drops = 0;
    for (let i = 0; i < seconds * 60; i++) {
      time += DT;
      const frame = reactor.sample(DT);
      if (frame?.inBreak) broken += DT;
      if (frame && frame.drop > 0) drops++;
    }
    return { broken, drops };
  };
  return { play };
}

afterEach(() => vi.unstubAllGlobals());

describe("a breakdown", () => {
  it("is not the gap between two kicks", async () => {
    const { play } = await rig();
    expect(play(40, true)).toEqual({ broken: 0, drops: 0 });
  });

  it("is heard for as long as the bass is away, and ends in one drop", async () => {
    const { play } = await rig();
    play(20, true);
    const away = play(12, false);
    expect(away.broken).toBeGreaterThan(8);
    expect(away.drops).toBe(0);
    const back = play(4, true);
    expect(back.broken).toBeLessThan(0.3);
    expect(back.drops).toBe(1);
  });

  it("is not a song that never had any bass", async () => {
    const { play } = await rig();
    expect(play(30, false).broken).toBe(0);
  });
});
