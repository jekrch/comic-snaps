#!/usr/bin/env bun
/**
 * The feel bench: is the picture being shaken, and do the speeds follow the song?
 *
 *   bun scripts/audio-feel.mjs track.wav [more.wav] [--fps 60] [--attack 0.7]
 *
 * Give it real music. A synthesised drum part says nothing about vocals, reverb
 * or a mix, which is where a binding that looks good on paper falls apart.
 *
 *   jolt      99th percentile acceleration of the frame's edge, frames/s^2
 *   turns     times a second the picture reverses direction by a visible amount
 *   speed     95th percentile speed of the frame's edge, frames/s
 *   follow    correlation of the camera's rate with the bass actually playing
 *   range     fast passages over slow ones, as a ratio of the camera's rate
 *   flicker   times a second the colour separation reverses by over 5%
 *
 * Follow and range should be large and the rest small. It cannot say
 * whether the result is beautiful.
 */
import { AudioReactor } from "../src/components/viz/engine/AudioReactor.ts";
import { AudioBinding } from "../src/components/viz/engine/audioBind.ts";
import { SafetyGovernor } from "../src/components/viz/engine/safety.ts";
import { TAP_HOP } from "../src/components/viz/engine/audioTap.ts";
import { DEFAULT_CONFIG, DEFAULT_POST } from "../src/components/viz/vizConfig.ts";
import { RATE, installStubs, readWav } from "./audio-harness.mjs";

const args = process.argv.slice(2);
const files = [];
const options = { fps: 60, attack: DEFAULT_CONFIG.attack, reactivity: DEFAULT_CONFIG.reactivity };
while (args.length) {
  const arg = args.shift();
  if (arg.startsWith("--")) options[arg.slice(2)] = Number(args.shift());
  else files.push(arg);
}
if (!files.length) {
  console.error("usage: bun scripts/audio-feel.mjs track.wav [...] [--fps n] [--attack n] [--reactivity n]");
  process.exit(1);
}

/** Direction changes a second, ignoring any smaller than `floor`. */
function turns(values, floor, seconds) {
  let count = 0;
  let high = values[0];
  let low = values[0];
  let direction = 0;
  for (const value of values) {
    high = Math.max(high, value);
    low = Math.min(low, value);
    const now = direction >= 0 && high - value > floor ? -1 : direction <= 0 && value - low > floor ? 1 : 0;
    if (now === 0) continue;
    if (direction !== 0) count++;
    direction = now;
    high = low = value;
  }
  return count / seconds;
}

const at = (values, share) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * share)];

function correlation(a, b) {
  const mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb || 1);
}

async function run(path) {
  const wav = readWav(path);
  const samples = wav.samples ?? wav;
  const { context, analyser } = installStubs(samples);
  const reactor = new AudioReactor();
  await reactor.start("mic");
  const binding = new AudioBinding();
  const safety = new SafetyGovernor();
  const dt = 1 / options.fps;
  let hop = 0;
  // The bass as a listener has it: low-passed at 150Hz, then a quarter second.
  let low = 0, heard = 0, read = 0;
  const x = [], y = [], scale = [], rate = [], bass = [], chroma = [];
  for (let time = dt; time < samples.length / RATE; time += dt) {
    context.currentTime = time;
    analyser.position = Math.floor(time * RATE);
    while ((hop + 1) * TAP_HOP <= time * RATE) {
      reactor.pushHop(samples.subarray(hop * TAP_HOP, ++hop * TAP_HOP));
    }
    for (; read < time * RATE; read++) {
      low += (samples[read] - low) * (1 - Math.exp((-2 * Math.PI * 150) / RATE));
      heard += (Math.abs(low) - heard) / (0.25 * RATE);
    }
    binding.update(reactor.sample(dt), options.reactivity, options.attack, DEFAULT_CONFIG.audioLift, dt, safety);
    if (time < 8) continue;
    const post = { ...DEFAULT_POST };
    binding.applyPost(post);
    const move = binding.glide;
    scale.push(binding.pulse(0) * move.overscan);
    x.push(move.x);
    y.push(move.y);
    rate.push(binding.flight);
    bass.push(heard);
    chroma.push(post.chroma);
  }
  reactor.stop();
  const seconds = x.length * dt;
  const speed = [], jolt = [];
  let vx = 0, vy = 0;
  for (let i = 1; i < x.length; i++) {
    const ex = (x[i] - x[i - 1] + (scale[i] - scale[i - 1]) / 2) / dt;
    const ey = (y[i] - y[i - 1] + (scale[i] - scale[i - 1]) / 2) / dt;
    speed.push(Math.hypot(ex, ey));
    if (i > 1) jolt.push(Math.hypot(ex - vx, ey - vy) / dt);
    vx = ex;
    vy = ey;
  }
  return [
    at(jolt, 0.99).toFixed(2),
    (turns(scale, 0.002, seconds) + turns(x, 0.001, seconds) + turns(y, 0.001, seconds)).toFixed(2),
    at(speed, 0.95).toFixed(3),
    correlation(rate, bass).toFixed(2),
    (at(rate, 0.95) / at(rate, 0.05)).toFixed(2),
    turns(chroma, chroma.reduce((a, b) => a + b, 0) / chroma.length * 0.05, seconds).toFixed(2),
  ];
}

const row = (cells) => console.log(cells.map((c, i) => (i ? String(c).padStart(9) : String(c).padEnd(20))).join(""));
row(["track", "jolt", "turns/s", "speed", "follow", "range", "flicker"]);
for (const file of files) row([file.split("/").pop().slice(0, 18), ...(await run(file))]);
