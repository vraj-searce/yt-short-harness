// Narration: every spoken line of a storyboard, synthesized by ElevenLabs (when brand.json asks for it and a key
// is set) or the Mac's own voices (tools/speak.swift), with the time of every word so captions can follow the
// voice. Lines are cached by everything that changes how they sound.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { ROOT, SHORTS, run, log } from "./lib.mjs";

const TOOL_SRC = path.join(ROOT, "tools", "speak.swift");
const TOOL = path.join(ROOT, "tools", ".bin", "speak");
const CACHE = path.join(SHORTS, ".cache", "voice");

/** Words per second for estimates before anything is synthesized: a little slower than the voice really is
 * (about 2.7 at rate 0.45), so an estimate errs long. The real length is measured after synthesis. */
export const WORDS_PER_SECOND = 2.6;

/**
 * Every spoken line in order: a scene's `say`, and for visual scenes each step's `ask` then `say`.
 * ids: "s3" (scene 3's say), "s3.1.ask" and "s3.1" (scene 3, step 1). Scenes are 0-based, steps 0-based.
 */
export function lines(sb) {
  const out = [];
  (sb.scenes || []).forEach((s, i) => {
    if (s.say) out.push({ id: `s${i}`, text: s.say });
    (s.type === "visual" ? s.steps || [] : []).forEach((st, k) => {
      if (st.ask) out.push({ id: `s${i}.${k}.ask`, text: st.ask });
      if (st.say) out.push({ id: `s${i}.${k}`, text: st.say });
    });
  });
  return out;
}

export const hasNarration = (sb) => lines(sb).length > 0;

/** Seconds a line will take, before synthesis. */
export const estimate = (text) => 0.25 + String(text).split(/\s+/).filter(Boolean).length / WORDS_PER_SECOND;

/** What the synthesizer should read: no emphasis marks, and symbols it would read oddly said in words. */
export const spoken = (text) => String(text).replace(/[*_]/g, "").replace(/\s+/g, " ").trim();

async function tool() {
  const stale = !fs.existsSync(TOOL) || fs.statSync(TOOL).mtimeMs < fs.statSync(TOOL_SRC).mtimeMs;
  if (stale) {
    log("building the speech tool (once)…");
    fs.mkdirSync(path.dirname(TOOL), { recursive: true });
    await run("swiftc", ["-O", TOOL_SRC, "-o", TOOL]);
  }
  return TOOL;
}

/**
 * Synthesize lines → Map id → { file, duration, words: [{ text, start, end }], voice }.
 * narrator (brand.json): { provider: "elevenlabs", voice, model, settings, fallback } speaks through ElevenLabs
 * (needs ELEVENLABS_API_KEY, in the environment or shorts-harness/.env); otherwise, or when there's no key, the Mac's
 * own voices: { voice: "Ava (Premium)", rate: 0.45 } (rate is AVSpeechUtterance's, 0–1; 0.45 is about 2.7 words
 * a second).
 */
export async function speak(list, narrator = {}) {
  let out;
  if (narrator.provider === "elevenlabs") {
    const key = elevenKey();
    if (key) out = await elevenSpeak(list, narrator, key);
    else {
      const fb = narrator.fallback || { voice: "Ava (Premium)", rate: 0.45 };
      const who = fb.provider === "edge" ? "an Edge voice" : "the Mac voice";
      log(process.env.SHORTS_FREE ? `narration: --free, so ${who} reads it instead of ElevenLabs` : `narration: brand.json asks for ElevenLabs but there's no ELEVENLABS_API_KEY (environment or shorts-harness/.env), so ${who} reads it`);
      out = fb.provider === "edge" ? await edgeOrMac(list, { ...narrator, ...fb }) : await macSpeak(list, { ...narrator, ...fb });
    }
  } else if (narrator.provider === "edge") out = await edgeOrMac(list, narrator);
  else out = await macSpeak(list, narrator);
  // With a key, an ElevenLabs failure (quota, network, a bad voice) stops the run rather than switching voice
  // halfway through a series: fix it, or remove the key to use the fallback on purpose.
  for (const l of list) {
    const v = out.get(l.id);
    if (!v) throw new Error(`the speech tool returned nothing for "${l.text}"`);
    out.set(l.id, { ...v, text: l.text, words: joinDots(v.words, narrator.hosts) });
  }
  return out;
}

async function macSpeak(list, narrator) {
  const voice = narrator.voice || "Ava (Premium)", rate = String(narrator.rate ?? 0.45);
  fs.mkdirSync(CACHE, { recursive: true });
  const key = (text) => crypto.createHash("sha1").update(`${voice}|${rate}|${spoken(text)}`).digest("hex").slice(0, 16);
  const out = new Map(), todo = new Map(); // key → { text, ids }: lines with the same words are spoken once
  for (const l of list) {
    const k = key(l.text), meta = path.join(CACHE, `${k}.json`);
    const hit = fs.existsSync(meta) && fs.existsSync(path.join(CACHE, `${k}.wav`)) ? JSON.parse(fs.readFileSync(meta, "utf8")) : null;
    // A line spoken by a stand-in voice isn't reused across runs, so it picks up the right voice once that's
    // installed; within one run it's spoken once.
    if (hit && !/isn't installed/.test(hit.voice || "")) out.set(l.id, { ...hit, file: path.join(CACHE, `${k}.wav`) });
    else if (standIn.has(k)) out.set(l.id, { ...standIn.get(k) });
    else {
      if (!todo.has(k)) todo.set(k, { text: spoken(l.text), ids: [] });
      todo.get(k).ids.push(l.id);
    }
  }
  if (todo.size) {
    const res = await runSpeak(await tool(), voice, rate, [...todo].map(([k, x]) => ({ id: k, text: x.text })));
    for (const r of res.lines) {
      const meta = { duration: r.duration, words: r.words, voice: res.voice };
      fs.writeFileSync(path.join(CACHE, `${r.id}.json`), JSON.stringify(meta));
      if (/isn't installed/.test(res.voice)) standIn.set(r.id, { ...meta, file: r.file });
      for (const id of todo.get(r.id)?.ids || []) out.set(id, { ...meta, file: r.file });
    }
    log(`narration: ${todo.size} new line${todo.size === 1 ? "" : "s"} in ${res.voice}`);
    if (/isn't installed/.test(res.voice)) log(`  for a natural voice, install "${voice}": System Settings → Accessibility → Spoken Content → System voice → Manage Voices`);
  }
  return out;
}
const standIn = new Map();

// ── Edge (Microsoft Edge's online voices, through edge-tts in tools/.venv) ───────────────────────────────
// Free and far less robotic than the Mac voices, so it's the fallback when there's no ElevenLabs key. It needs
// the network; without it (or without tools/.venv) the Mac voice reads instead.
const EDGE_PY = path.join(ROOT, "tools", ".venv", "bin", "python");
async function edgeOrMac(list, narrator) {
  try {
    return await edgeSpeak(list, narrator);
  } catch (e) {
    log(`narration: the Edge voice failed (${String(e.message || e).split("\n")[0].slice(0, 160)}), so the Mac voice reads it`);
    return macSpeak(list, { ...narrator, voice: narrator.macVoice || "Ava (Premium)", rate: narrator.macRate ?? 0.45 });
  }
}
async function edgeSpeak(list, narrator) {
  if (!fs.existsSync(EDGE_PY)) throw new Error("edge-tts isn't installed (uv venv tools/.venv && VIRTUAL_ENV=tools/.venv uv pip install edge-tts)");
  const voice = narrator.voice || "en-US-AndrewMultilingualNeural", rate = String(narrator.rate ?? "+0%");
  if (!/^[\w-]+$/.test(voice) || !/^[+-]\d{1,3}%$/.test(rate)) throw new Error(`an Edge voice is a name like en-US-AndrewMultilingualNeural and its rate like "+10%" (got ${voice}, ${rate})`);
  fs.mkdirSync(CACHE, { recursive: true });
  const key = (text) => crypto.createHash("sha1").update(`edge|${voice}|${rate}|${spoken(text)}`).digest("hex").slice(0, 16);
  const out = new Map(), todo = new Map();
  for (const l of list) {
    const k = key(l.text), meta = path.join(CACHE, `${k}.json`), mp3 = path.join(CACHE, `${k}.mp3`);
    if (fs.existsSync(meta) && fs.existsSync(mp3)) out.set(l.id, { ...JSON.parse(fs.readFileSync(meta, "utf8")), file: mp3 });
    else { if (!todo.has(k)) todo.set(k, { text: spoken(l.text), ids: [] }); todo.get(k).ids.push(l.id); }
  }
  if (todo.size) {
    const res = JSON.parse(await run(EDGE_PY, [path.join(ROOT, "tools", "edge_speak.py"), voice, rate, CACHE], { input: JSON.stringify([...todo].map(([id, x]) => ({ id, text: x.text }))) }));
    for (const r of res) {
      const duration = speechEnd(r.file, seconds(r.file));
      // Edge's word events drop punctuation: put the words back as written when they line up one for one
      const written = todo.get(r.id).text.split(/\s+/).filter(Boolean);
      const words = (written.length === r.words.length ? r.words.map((w, i) => ({ ...w, text: written[i] })) : r.words)
        .map((w) => ({ text: w.text, start: Math.min(w.start, duration), end: Math.min(Math.max(w.end, w.start), duration) }));
      const meta = { duration, words, voice: `${voice} (Edge)` };
      fs.writeFileSync(path.join(CACHE, `${r.id}.json`), JSON.stringify(meta));
      for (const id of todo.get(r.id).ids) out.set(id, { ...meta, file: r.file });
    }
    log(`narration: ${todo.size} new line${todo.size === 1 ? "" : "s"} in ${voice} (Edge)`);
  }
  return out;
}

// ── ElevenLabs ──────────────────────────────────────────────────────────────────────────────────────
// Each line is read with the lines either side of it as context (previous_text / next_text), so the short
// sounds like one person talking rather than separate clips. Word times come from the character alignment.
const ELEVEN = "https://api.elevenlabs.io/v1";
const ELEVEN_SETTINGS = { stability: 0.45, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true, speed: 1.0 };

/** The API key: ELEVENLABS_API_KEY in the environment, else in shorts-harness/.env. Never logged. */
/** The key to use: none under --free (Edge voice, Whisper check). */
export function elevenKey() {
  return process.env.SHORTS_FREE ? null : storedElevenKey();
}

/** The key as stored, even under --free (to keep it out of planner answers). */
export function storedElevenKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  const env = path.join(ROOT, ".env");
  if (!fs.existsSync(env)) return null;
  const m = fs.readFileSync(env, "utf8").match(/^\s*(?:export\s+)?ELEVENLABS_API_KEY\s*=\s*["']?([^"'\s#]+)/m);
  return m ? m[1] : null;
}

async function eleven(key, route, init = {}) {
  const wait = (attempt) => new Promise((ok) => setTimeout(ok, 1500 * 2 ** attempt));
  for (let attempt = 0; ; attempt++) {
    let r;
    try {
      r = await fetch(`${ELEVEN}${route}`, { ...init, signal: AbortSignal.timeout(90000), headers: { "xi-api-key": key, "Content-Type": "application/json", ...(init.headers || {}) } });
    } catch (e) {
      // no answer (network down, reset, or 90 s with nothing): try again a few times, then say so
      if (attempt < 3) { await wait(attempt); continue; }
      throw new Error(`ElevenLabs ${route.split("?")[0]}: no answer (${e.name === "TimeoutError" ? "timed out" : e.cause?.code || e.message})`);
    }
    if (r.ok) return r.json();
    const body = await r.text().catch(() => "");
    // too many at once or a passing server error: wait and try again; anything else is a real problem
    if ((r.status === 429 || r.status >= 500) && attempt < 4) { await wait(attempt); continue; }
    let msg = body;
    try { const j = JSON.parse(body); msg = j.detail?.message || j.detail?.[0]?.msg || JSON.stringify(j.detail || j); } catch { /* plain text */ }
    const hint = r.status === 401 ? " (is the key right, and does it allow this? A key limited to text to speech can't list voices: set narrator.voiceId)" : r.status === 402 ? " (the plan's characters have run out)" : "";
    throw new Error(`ElevenLabs ${route.split("?")[0]} → ${r.status}: ${String(msg).slice(0, 300)}${hint}`);
  }
}

/** A voice id from brand.json's `voiceId`, or the voice whose name starts with `voice` (e.g. "George"). */
let voiceList = null;
async function elevenVoice(key, narrator) {
  if (narrator.voiceId) return { id: narrator.voiceId, name: narrator.voice || narrator.voiceId };
  const want = String(narrator.voice || "").trim().toLowerCase();
  if (!want) throw new Error('brand.json narrator needs a "voice" (an ElevenLabs voice name) or a "voiceId"');
  voiceList ||= (await eleven(key, "/voices")).voices || [];
  const short = (x) => x.name.split(/ [-–] /)[0];
  const names = () => voiceList.map(short).join(", ");
  const exact = voiceList.filter((x) => x.name.toLowerCase() === want || short(x).toLowerCase() === want);
  const pick = exact.length ? exact : voiceList.filter((x) => x.name.toLowerCase().startsWith(want));
  if (!pick.length) throw new Error(`ElevenLabs has no voice named "${narrator.voice}" in this account; voices: ${names()}`);
  if (pick.length > 1) throw new Error(`"${narrator.voice}" matches several ElevenLabs voices (${pick.map(short).join(", ")}); give more of the name or a voiceId`);
  return { id: pick[0].voice_id, name: short(pick[0]) };
}

/** Character alignment → words as written (punctuation attached, like the Mac voices give them). */
function wordsFrom(al, duration) {
  const words = [];
  let cur = null;
  (al?.characters || []).forEach((ch, k) => {
    const a = al.character_start_times_seconds[k], b = al.character_end_times_seconds[k];
    if (/\s/.test(ch)) { if (cur) words.push(cur); cur = null; return; }
    if (!cur) cur = { text: "", start: a, end: b };
    cur.text += ch;
    cur.end = b;
  });
  if (cur) words.push(cur);
  return words.map((w) => ({ text: w.text, start: Math.min(w.start, duration), end: Math.min(Math.max(w.end, w.start), duration) }));
}

/**
 * What ElevenLabs is sent: each whole word in `pronounce` swapped for how to say it ({ "venv": "V-E-N-V" }), so
 * a name is said the way it's meant while captions still show it as written. Returns the text to send and, for
 * each written word, how many sent words it became.
 */
function respell(text, pronounce = {}) {
  const table = new Map(Object.entries(pronounce || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const parts = text.split(/\s+/).filter(Boolean).map((w) => {
    const m = w.match(/^([^A-Za-z0-9]*)(.*?)((?:'s)?[^A-Za-z0-9]*)$/);
    const say = table.get(m[2].toLowerCase());
    return say ? `${m[1]}${say}${m[3]}` : w;
  });
  return { text: parts.join(" "), spans: parts.map((p) => p.split(/\s+/).length) };
}
/** Sent words' times → the written words (several sent words can make one written word). */
function unspell(written, sent, spans) {
  const ws = written.split(/\s+/).filter(Boolean);
  if (spans.reduce((a, b) => a + b, 0) !== sent.length || ws.length !== spans.length) {
    // the API split the words differently: keep its words (captions may show a respelling) and say so
    if (sent.length) log(`  note: word times for "${written}" didn't line up word for word; its captions follow what was said`);
    return sent;
  }
  let k = 0;
  return ws.map((text, i) => { const a = sent[k], b = sent[k + spans[i] - 1]; k += spans[i]; return { text, start: a.start, end: b.end }; });
}

/** Where the speech ends: ElevenLabs leaves up to half a second of quiet at the end of a line. */
function speechEnd(file, duration) {
  const r = spawnSync("ffmpeg", ["-v", "info", "-i", file, "-af", "silencedetect=noise=-45dB:d=0.08", "-f", "null", "-"]);
  const starts = [...String(r.stderr).matchAll(/silence_start: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
  const ends = [...String(r.stderr).matchAll(/silence_end: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
  const last = starts[starts.length - 1];
  // a quiet stretch that runs to the end of the file (silencedetect closes it at the end)
  const trailing = Number.isFinite(last) && starts.length > 0 && (ends.length < starts.length || Math.abs(ends[ends.length - 1] - duration) < 0.03);
  return trailing ? Math.min(duration, last + 0.06) : duration;
}

const seconds = (file) => {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const d = parseFloat(String(r.stdout));
  if (!Number.isFinite(d)) throw new Error(`can't read the length of ${file}`);
  return d;
};

async function elevenSpeak(list, narrator, key) {
  fs.mkdirSync(CACHE, { recursive: true });
  const voice = await elevenVoice(key, narrator);
  const model = narrator.model || "eleven_v4";
  const settings = { ...ELEVEN_SETTINGS, ...(narrator.settings || {}) };
  const context = narrator.context !== false && !/^eleven_v3/.test(model); // v3 refuses previous/next text
  const say = (l) => respell(spoken(l.text), narrator.pronounce);
  const jobs = list.map((l, k) => {
    const { text, spans } = say(l);
    const previous_text = context && k > 0 ? say(list[k - 1]).text : undefined;
    const next_text = context && k + 1 < list.length ? say(list[k + 1]).text : undefined;
    const id = crypto.createHash("sha1").update(JSON.stringify(["eleven", voice.id, model, settings, previous_text, text, next_text])).digest("hex").slice(0, 16);
    return { l, text, spans, previous_text, next_text, id, mp3: path.join(CACHE, `${id}.mp3`), meta: path.join(CACHE, `${id}.json`) };
  });
  const cached = (j) => {
    if (!fs.existsSync(j.mp3) || !fs.existsSync(j.meta)) return null;
    try { return JSON.parse(fs.readFileSync(j.meta, "utf8")); } catch { return null; } // half-written: make it again
  };
  const out = new Map(), todo = [...new Map(jobs.filter((j) => !cached(j)).map((j) => [j.id, j])).values()];
  let chars = 0;
  // a few at a time: the account allows only so many requests at once
  const queue = [...todo];
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    for (let j; (j = queue.shift()); ) {
      const body = { text: j.text, model_id: model, voice_settings: settings, previous_text: j.previous_text, next_text: j.next_text };
      let res;
      try {
        res = await eleven(key, `/text-to-speech/${voice.id}/with-timestamps?output_format=mp3_44100_128`, { method: "POST", body: JSON.stringify(body) });
        if (!res?.audio_base64) throw new Error("ElevenLabs answered without any audio");
      } catch (e) {
        queue.length = 0; // stop the other workers spending characters on a run that has failed
        throw new Error(`${e.message} (voice ${voice.name}, model ${model}, line "${j.l.text.slice(0, 60)}")`);
      }
      fs.writeFileSync(j.mp3, Buffer.from(res.audio_base64, "base64"));
      const duration = speechEnd(j.mp3, seconds(j.mp3));
      const words = unspell(spoken(j.l.text), wordsFrom(res.alignment || res.normalized_alignment, duration), j.spans);
      if (!words.length) log(`  note: ElevenLabs gave no word times for "${j.l.text.slice(0, 60)}"; it gets no captions`);
      const meta = { duration, words, voice: `${voice.name} (ElevenLabs ${model})` };
      fs.writeFileSync(`${j.meta}.tmp`, JSON.stringify(meta));
      fs.renameSync(`${j.meta}.tmp`, j.meta); // all or nothing, so a crash never leaves half a file
      chars += j.text.length;
    }
  }));
  for (const j of jobs) out.set(j.l.id, { ...cached(j), file: j.mp3 });
  if (todo.length) log(`narration: ${todo.length} new line${todo.length === 1 ? "" : "s"} in ${voice.name} (ElevenLabs ${model}), ${chars} characters`);
  return out;
}

/**
 * "whiteboard dot venv dot in" is said that way but captioned as written: one word, whiteboard.venv.in. Only a
 * run that is a known host (`hosts`, e.g. brand.json's url) or looks like one (name dot name dot short ending)
 * is joined, so "the dot product" stays as it is.
 */
function joinDots(words = [], hosts = []) {
  const known = new Set((hosts || []).map((h) => String(h).toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "")));
  const bare = (w) => w.text.replace(/[.,;:?!]+$/, "");
  const out = [];
  for (let k = 0; k < words.length; k++) {
    const parts = [words[k]];
    let j = k;
    while (/^dot$/i.test(words[j + 1]?.text || "") && words[j + 2] && /^[a-z0-9-]+[.,;:?!]*$/i.test(words[j + 2].text) && /^[a-z0-9-]+$/i.test(parts[parts.length - 1].text)) {
      parts.push(words[j + 2]);
      j += 2;
    }
    const host = parts.map(bare).join(".");
    const looksLike = parts.length >= 3 && parts.every((w) => /^[a-z0-9-]+$/i.test(bare(w))) && /^[a-z]{2,6}$/i.test(bare(parts[parts.length - 1]));
    if (parts.length > 1 && (known.has(host.toLowerCase()) || looksLike)) {
      const last = parts[parts.length - 1];
      out.push({ text: host + last.text.slice(bare(last).length), start: parts[0].start, end: last.end });
      k = j;
    } else out.push(words[k]);
  }
  return out;
}

function runSpeak(bin, voice, rate, items) {
  return new Promise((resolve, reject) => {
    import("child_process").then(({ spawn }) => {
      const child = spawn(bin, [voice, rate, CACHE], { stdio: ["pipe", "pipe", "pipe"] });
      let out = "", err = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.on("error", reject);
      child.on("close", (code) => {
        if (code !== 0) return reject(new Error(`speak exited ${code}: ${err.slice(-800)}`));
        const used = (err.match(/voice: (.*)/) || [])[1] || "the default voice";
        resolve({ lines: JSON.parse(out), voice: used });
      });
      child.stdin.end(JSON.stringify(items));
    });
  });
}
