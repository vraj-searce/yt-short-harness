// The soundtrack: narration placed where the storyboard's timing put it, small synthesized sounds on the
// engine's cues (a packet leaving, a cell flipping, a result landing), optional music, all mixed in memory,
// with sounds and music ducked under the voice and the whole thing normalized to YouTube's loudness (-14 LUFS).
// Everything is generated here from the timeline, so the same storyboard always gives the same audio.
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { ASSETS, log } from "./lib.mjs";

const SR = 48000;

// ── synthesis ─────────────────────────────────────────────────────────────────────────────────────
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const buf = (sec) => new Float32Array(Math.max(1, Math.round(sec * SR)));
/** A gliding sine (f0 → f1, exponential), shaped by a short attack and an exponential decay of time constant tau. */
function tone(out, { at = 0, dur, f0, f1 = f0, attack = 0.004, tau = dur / 3, gain = 1, hann = false }) {
  const n0 = Math.round(at * SR), n = Math.round(dur * SR);
  let ph = 0;
  for (let k = 0; k < n && n0 + k < out.length; k++) {
    const x = k / SR, u = k / n;
    const f = f0 * Math.pow(f1 / f0, u);
    ph += (2 * Math.PI * f) / SR;
    const env = hann ? Math.sin(Math.PI * u) ** 2 : Math.min(1, x / attack) * Math.exp(-x / tau) * Math.min(1, (n - k) / (0.004 * SR));
    out[n0 + k] += Math.sin(ph) * env * gain;
  }
  return out;
}
/** Filtered noise (one-pole low and high pass), optionally with a moving cutoff and a fluttering level. */
function noise(out, { at = 0, dur, lp = 8000, lp1 = lp, hp = 20, attack = 0.003, tau = dur / 3, gain = 1, hann = false, flutter = 0, seed = 7 }) {
  const r = rng(seed), n0 = Math.round(at * SR), n = Math.round(dur * SR);
  let lo = 0, hiPrev = 0, hiOut = 0;
  const aHp = Math.exp((-2 * Math.PI * hp) / SR);
  for (let k = 0; k < n && n0 + k < out.length; k++) {
    const x = k / SR, u = k / n;
    const cut = lp * Math.pow(lp1 / lp, u), aLp = 1 - Math.exp((-2 * Math.PI * cut) / SR);
    const w = r() * 2 - 1;
    lo += aLp * (w - lo);
    hiOut = aHp * (hiOut + lo - hiPrev);
    hiPrev = lo;
    const env = hann ? Math.sin(Math.PI * u) ** 2 : Math.min(1, x / attack) * Math.exp(-x / tau) * Math.min(1, (n - k) / (0.004 * SR));
    const fl = flutter ? 0.55 + 0.45 * Math.sin(2 * Math.PI * flutter * x + 3 * Math.sin(2 * Math.PI * 3.1 * x)) : 1;
    out[n0 + k] += hiOut * env * fl * gain;
  }
  return out;
}

/** The sound kit. Quiet, short and soft-edged: they mark what happens, they don't perform. */
const KIT = {
  tick: () => tone(tone(buf(0.05), { dur: 0.05, f0: 1650, tau: 0.009, gain: 0.5 }), { dur: 0.05, f0: 3300, tau: 0.005, gain: 0.12 }),
  flip: () => tone(noise(buf(0.04), { dur: 0.04, lp: 7000, hp: 1800, tau: 0.008, gain: 0.9, seed: 11 }), { dur: 0.03, f0: 900, f1: 1300, tau: 0.008, gain: 0.18 }),
  pop: () => tone(buf(0.12), { dur: 0.12, f0: 540, f1: 250, attack: 0.002, tau: 0.035, gain: 0.6 }),
  sweep: () => tone(tone(buf(0.34), { dur: 0.34, f0: 320, f1: 720, hann: true, gain: 0.26 }), { dur: 0.34, f0: 640, f1: 1440, hann: true, gain: 0.07 }),
  rise: () => tone(buf(0.46), { dur: 0.46, f0: 260, f1: 520, hann: true, gain: 0.22 }),
  swoosh: () => noise(buf(0.36), { dur: 0.36, lp: 500, lp1: 3200, hp: 180, hann: true, gain: 0.55, seed: 3 }),
  thud: () => noise(tone(buf(0.22), { dur: 0.22, f0: 98, f1: 58, attack: 0.002, tau: 0.06, gain: 0.85 }), { dur: 0.08, lp: 420, tau: 0.02, gain: 0.5, seed: 5 }),
  buzz: () => tone(tone(buf(0.24), { dur: 0.24, f0: 196, hann: true, gain: 0.24 }), { dur: 0.24, f0: 207.6, hann: true, gain: 0.2 }),
  chime: () => tone(tone(tone(buf(0.9), { dur: 0.9, f0: 1046.5, tau: 0.32, gain: 0.32 }), { dur: 0.9, f0: 1568, tau: 0.22, gain: 0.18 }), { dur: 0.9, f0: 2093, tau: 0.12, gain: 0.07 }),
  pen: () => noise(buf(0.3), { dur: 0.3, lp: 5200, hp: 1400, hann: true, flutter: 17, gain: 0.32, seed: 9 }),
  snip: () => { const b = buf(0.12); tone(b, { dur: 0.04, f0: 2400, tau: 0.006, gain: 0.4 }); return tone(b, { at: 0.06, dur: 0.04, f0: 2600, tau: 0.006, gain: 0.35 }); },
  warn: () => { const b = buf(0.26); tone(b, { dur: 0.09, f0: 440, hann: true, gain: 0.3 }); return tone(b, { at: 0.14, dur: 0.09, f0: 440, hann: true, gain: 0.3 }); },
  down: () => tone(buf(0.38), { dur: 0.38, f0: 300, f1: 105, attack: 0.005, tau: 0.16, gain: 0.4 }),
  ask: () => { const b = buf(0.32); tone(b, { dur: 0.13, f0: 523.3, hann: true, gain: 0.22 }); return tone(b, { at: 0.12, dur: 0.18, f0: 784, hann: true, gain: 0.22 }); },
};
const kit = new Map();
const sfxOf = (kind) => { if (!kit.has(kind)) kit.set(kind, (KIT[kind] || KIT.tick)()); return kit.get(kind); };

// ── reading and writing audio ─────────────────────────────────────────────────────────────────────
function ffmpeg(args, { stdout = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let err = "";
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(stdout ? Buffer.concat(chunks) : err) : reject(new Error(`ffmpeg exited ${code}: ${err.slice(-800)}`))));
  });
}
/** Any audio file → mono float samples at SR. */
async function load(file, { seconds, loop = false } = {}) {
  const args = ["-v", "error", ...(loop ? ["-stream_loop", "-1"] : []), "-i", file, ...(seconds ? ["-t", String(seconds)] : []), "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"];
  const b = await ffmpeg(args, { stdout: true });
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
}
/** Mono float samples → a 32-bit float WAV (no clipping: the mix can go over full scale before it's normalized). */
function writeWav(file, mono) {
  const n = mono.length, data = Buffer.alloc(n * 4);
  for (let k = 0; k < n; k++) data.writeFloatLE(mono[k], k * 4);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(32, 34); h.write("data", 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}

// ── the mix ───────────────────────────────────────────────────────────────────────────────────────
/** Where each narration line plays, in seconds from the start: [{ id, at, dur, file }]. */
export function narrationTimeline(story, voice) {
  const out = [];
  const add = (id, v, start) => { const f = voice?.get(id)?.file; if (v && f) out.push({ id, at: start + v.at, dur: v.dur, file: f }); };
  story.scenes.forEach((s, i) => {
    add(`s${i}`, s.voice, s.start);
    (s.type === "visual" ? s.steps || [] : []).forEach((st, k) => { add(`s${i}.${k}.ask`, st.askVoice, s.start); add(`s${i}.${k}`, st.voice, s.start); });
  });
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Build the soundtrack and write it to `out` (48 kHz stereo WAV, -14 LUFS integrated, true peak under -1.5 dBTP).
 * sound: { effects: true, effectsGain: 0.5, music: "file in assets/", musicGain: 0.12 }. Returns a summary.
 */
export async function soundtrack(story, cues, voice, out, sound = {}) {
  // played faster by story.pace (pitch kept), so it matches the paced frames
  const tempo = story.pace && story.pace !== 1 ? `atempo=${story.pace},` : "";
  const N = Math.ceil(story.duration * SR) + SR / 2;
  const mix = new Float32Array(N), sfx = new Float32Array(N), speech = new Float32Array(N);
  const lines = narrationTimeline(story, voice);
  for (const l of lines) {
    const pcm = await load(l.file);
    const n0 = Math.round(l.at * SR);
    for (let k = 0; k < pcm.length && n0 + k < N; k++) speech[n0 + k] += pcm[k];
  }
  // Voice presence (with a little lead and tail), smoothed, so effects and music can step down under it.
  const duck = new Float32Array(N);
  for (const l of lines) for (let k = Math.max(0, Math.round((l.at - 0.08) * SR)); k < Math.min(N, Math.round((l.at + l.dur + 0.15) * SR)); k++) duck[k] = 1;
  const a = 1 - Math.exp(-1 / (0.06 * SR));
  for (let k = 1; k < N; k++) duck[k] = duck[k - 1] + a * (duck[k] - duck[k - 1]);

  let placed = 0;
  if (sound.effects !== false) {
    // Cues of the same kind within 30 ms are one sound; dense runs (a burst of packets) get quieter.
    const merged = [];
    for (const c of cues) {
      const prev = merged.findLast((m) => m.kind === c.kind && c.t - m.t < 0.03);
      if (prev) prev.gain = Math.max(prev.gain, c.gain); else merged.push({ ...c });
    }
    for (const c of merged) {
      const near = merged.filter((m) => Math.abs(m.t - c.t) < 0.5).length;
      const g = (sound.effectsGain ?? 0.5) * c.gain * (near > 6 ? Math.sqrt(6 / near) : 1);
      const s = sfxOf(c.kind), n0 = Math.round(c.t * SR);
      for (let k = 0; k < s.length && n0 + k < N; k++) sfx[n0 + k] += s[k] * g;
      placed++;
    }
  }
  let music = null;
  if (sound.music) {
    const file = fs.existsSync(sound.music) ? sound.music : path.join(ASSETS, sound.music);
    if (fs.existsSync(file)) music = await load(file, { seconds: story.duration + 0.5, loop: true });
  }
  for (let k = 0; k < N; k++) {
    const d = duck[k];
    let v = speech[k] + sfx[k] * (1 - 0.45 * d);
    if (music && k < music.length) {
      const fade = Math.min(1, k / SR / 1.2, Math.max(0, (story.duration - k / SR) / 1.6));
      v += music[k] * (sound.musicGain ?? 0.12) * (1 - 0.6 * d) * fade;
    }
    mix[k] = v;
  }
  const raw = out.replace(/\.wav$/, ".raw.wav");
  try {
    writeWav(raw, mix);
    let peak = 0;
    for (let k = 0; k < N; k++) peak = Math.max(peak, Math.abs(mix[k]));
    if (peak < 1e-4) {
      // nothing to hear: loudnorm can't measure silence, so write it as it is
      await ffmpeg(["-y", "-v", "error", "-i", raw, ...(tempo ? ["-af", tempo.slice(0, -1)] : []), "-ar", String(SR), "-ac", "2", "-c:a", "pcm_s16le", out]);
    } else {
      // Two-pass loudness normalization: measure, then apply linearly (no pumping).
      const target = "I=-14:TP=-1.5:LRA=11";
      const measured = await ffmpeg(["-hide_banner", "-i", raw, "-af", `${tempo}loudnorm=${target}:print_format=json`, "-f", "null", "-"]);
      const m = JSON.parse(measured.slice(measured.lastIndexOf("{"), measured.lastIndexOf("}") + 1));
      const ok = ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"].every((k) => Number.isFinite(Number(m[k])));
      await ffmpeg(["-y", "-v", "error", "-i", raw, "-af",
        ok ? `${tempo}loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true` : `${tempo}loudnorm=${target}`,
        "-ar", String(SR), "-ac", "2", "-c:a", "pcm_s16le", out]);
      try {
        await lift(out);
      } catch (e) {
        log(`sound: left the loudness as normalized (${String(e.message || e).split("\n")[0]})`);
      }
    }
  } finally {
    fs.rmSync(raw, { force: true });
  }
  return { lines: lines.length, sounds: placed, music: !!music };
}

/**
 * When a straight gain would push the mix's peaks past the ceiling, loudnorm falls back to its dynamic mode, and
 * that can land a dB or two quiet. Close the gap with plain gain, as far as the true-peak ceiling allows (at most
 * 6 dB). It only ever raises: loudnorm doesn't overshoot, and a mix that's too loud is still flagged by the check.
 */
export async function lift(file, { target = -14, ceiling = -1.5, most = 6 } = {}) {
  const got = await loudness(file);
  if (got.lufs == null || got.truePeak == null || got.lufs < -50) return 0; // unmeasurable, or near silence
  const gain = Math.min(target - got.lufs, ceiling - got.truePeak, most);
  if (!(gain > 0.3)) return 0;
  const tmp = file.replace(/\.wav$/, "") + ".lift.wav";
  try {
    await ffmpeg(["-y", "-v", "error", "-i", file, "-af", `volume=${gain.toFixed(2)}dB`, "-c:a", "pcm_s16le", tmp]);
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return gain;
}

/** Integrated loudness and true peak of a finished file, for the report. */
export async function loudness(file) {
  const outp = await ffmpeg(["-hide_banner", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const i = outp.match(/I:\s+(-?[\d.]+) LUFS/g), p = outp.match(/Peak:\s+(-?[\d.]+) dBFS/g);
  return { lufs: i ? +i.pop().match(/-?[\d.]+/)[0] : null, truePeak: p ? +p.pop().match(/-?[\d.]+/)[0] : null };
}
