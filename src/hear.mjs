// Listening check: the finished short's soundtrack, effects and all, transcribed by ElevenLabs Scribe and compared
// with the script, so a mumbled word, a misread name or a line drowned by a sound shows up without anyone
// listening. Without an ElevenLabs key, Whisper (small.en, on this Mac, through HyperFrames) listens instead.
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { ROOT } from "./lib.mjs";
import { elevenKey, spoken } from "./voice.mjs";

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SPELLING = { practise: "practice", practised: "practiced", practising: "practicing" };

/** Words to compare: lower case, no punctuation, numbers as digits ("ten thousand" and "10,000" both → 10000). */
export function words(text) {
  const raw = String(text).toLowerCase()
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/([a-z0-9])\.(?=[a-z])/g, "$1 dot ") // whiteboard.venv.in → whiteboard dot venv dot in
    .replace(/%/g, " percent")
    .replace(/[.,;:?!]+/g, " | ") // a number never runs across punctuation
    .replace(/[^a-z0-9'| ]+/g, " ")
    .split(/\s+/).filter(Boolean).map((w) => SPELLING[w] || w);
  // letters said one by one ("V-E-N-V", "v e n v") are one word: venv
  for (let k = 0; k < raw.length; k++) {
    let j = k;
    while (j < raw.length && /^[a-z]$/.test(raw[j])) j++;
    if (j - k >= 3) raw.splice(k, j - k, raw.slice(k, j).join(""));
  }
  const out = [];
  for (let k = 0; k < raw.length; k++) {
    // one number: [tens] [unit] [hundred] … [thousand] …; two units in a row are two numbers ("three nine")
    let n = null, j = k, cur = 0, total = 0, last = null;
    for (; j < raw.length; j++) {
      const w = raw[j];
      if (w === "and" && last === "big" && (SMALL.includes(raw[j + 1]) || raw[j + 1] in TENS)) continue; // "a hundred and twenty"
      if (w === "a" && last === null && (raw[j + 1] === "hundred" || raw[j + 1] === "thousand")) { cur = 1; last = "unit"; continue; }
      if (SMALL.includes(w) && (last === null || last === "tens" || last === "big")) { cur += SMALL.indexOf(w); last = "unit"; }
      else if (w in TENS && (last === null || last === "big")) { cur += TENS[w]; last = "tens"; }
      else if (w === "hundred" && (last === "unit")) { cur *= 100; last = "big"; }
      else if (w === "thousand" && (last === "unit" || last === "tens" || last === "big")) { total += cur * 1000; cur = 0; last = "big"; }
      else break;
      n = total + cur;
    }
    if (n !== null) { out.push(String(n)); k = j - 1; } else if (raw[k] !== "|") out.push(raw[k]);
  }
  return out;
}

/** Script words missing from what was heard (as a multiset, so a word said twice must be heard twice). */
export function missing(expected, heard) {
  const left = new Map();
  for (const w of heard) left.set(w, (left.get(w) || 0) + 1);
  const miss = [];
  for (const w of expected) {
    if (left.get(w)) left.set(w, left.get(w) - 1);
    else miss.push(w);
  }
  return miss;
}

/**
 * Transcribe mp4's sound and compare with the spoken lines. Returns null when there's no key, and { error } when
 * the check couldn't run: it's advice, so it never stops a finished render.
 */
export async function hear(mp4, lines) {
  const key = elevenKey();
  if (!key) return whisper(mp4, lines);
  const audio = mp4.replace(/\.mp4$/, "") + ".hear.mp3";
  try {
    // only the sound goes up: a small mp3, not the video
    const x = spawnSync("ffmpeg", ["-y", "-v", "error", "-i", mp4, "-vn", "-ac", "1", "-ar", "22050", "-c:a", "libmp3lame", "-b:a", "64k", audio]);
    if (x.status !== 0) return { error: `couldn't take the sound out of the video: ${String(x.stderr).slice(-200)}` };
    const form = new FormData();
    form.append("model_id", "scribe_v2");
    form.append("language_code", "en");
    form.append("tag_audio_events", "false");
    form.append("file", new Blob([fs.readFileSync(audio)], { type: "audio/mpeg" }), "soundtrack.mp3");
    const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(120000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: `${r.status}: ${JSON.stringify(j.detail || j).slice(0, 200)}` };
    const expected = words(lines.map((l) => spoken(l.text)).join(" "));
    return { heard: j.text || "", words: expected.length, missing: missing(expected, words(j.text || "")) };
  } catch (e) {
    return { error: e.name === "TimeoutError" ? "no answer in 2 minutes" : e.cause?.code || e.message };
  } finally {
    fs.rmSync(audio, { force: true });
  }
}

const HF = path.join(ROOT, "node_modules", ".bin", "hyperframes");
/** The same check with Whisper on this Mac (HyperFrames installs whisper.cpp and the model on first use). */
export async function whisper(mp4, lines) {
  if (!fs.existsSync(HF)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hear-"));
  try {
    const wav = path.join(dir, "sound.wav");
    const x = spawnSync("ffmpeg", ["-y", "-v", "error", "-i", mp4, "-vn", "-ac", "1", "-ar", "16000", wav]);
    if (x.status !== 0) return { error: `couldn't take the sound out of the video: ${String(x.stderr).slice(-200)}` };
    const r = spawnSync(HF, ["transcribe", wav, "--model", "small.en", "--engine", "whisper", "--json"], { cwd: dir, encoding: "utf8", timeout: 600000 });
    let res = {};
    try { res = JSON.parse(r.stdout); } catch { /* not JSON: an error */ }
    if (!res.ok || !res.transcriptPath) return { error: `Whisper: ${String(r.stderr || r.stdout).trim().split("\n").pop().slice(0, 200)}` };
    const heard = JSON.parse(fs.readFileSync(res.transcriptPath, "utf8")).map((w) => w.text).join(" ");
    const expected = words(lines.map((l) => spoken(l.text)).join(" "));
    return { heard, by: "whisper small.en", words: expected.length, missing: missing(expected, words(heard)) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
