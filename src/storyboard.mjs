// The storyboard: its JSON schema (what the planner must return), validation, and timing.
import fs from "fs";
import path from "path";
import { ASSETS } from "./lib.mjs";
import { estimate } from "./voice.mjs";

export const SCENE_TYPES = ["hook", "title", "text", "diagram", "visual", "list", "compare", "stat", "image", "video", "footage", "cta"];
export const MAX_SECONDS = 59;
/** Longest a storyboard may run before scheduling squeezes it to MAX_SECONDS (squeezing more rushes the motion). */
export const MAX_NATURAL_SECONDS = 68;

/**
 * Pace: the finished short plays this many times faster than its timeline (brand.json "pace", or --pace): every
 * frame and the sound track (pitch kept). The timeline stays as the narration times it; only the output is faster,
 * so a 55 s timeline at pace 1.375 is a 40 s Short. Lengths checked against MAX_SECONDS are the paced ones.
 */
let PACE = 1;
export function usePace(p) {
  const x = Number(p ?? 1);
  if (!(x >= 0.5 && x <= 2)) throw new Error(`pace is between 0.5 and 2 (got ${p})`);
  PACE = x;
}
export const pace = () => PACE;

/** The story as the viewer sees it: every time divided by its pace (for captions and checks on the finished file). */
export function paced(story) {
  const k = story.pace || 1;
  if (k === 1) return story;
  const TIMES = new Set(["start", "end", "duration", "at", "dur", "act", "seconds"]);
  const walk = (x) => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== "object") return x;
    const o = {};
    for (const [key, v] of Object.entries(x)) {
      if (TIMES.has(key) && typeof v === "number") o[key] = Math.round((v / k) * 1000) / 1000;
      else if (key === "intro" && Array.isArray(v)) o[key] = v.map((t) => Math.round((t / k) * 1000) / 1000);
      else o[key] = walk(v);
    }
    return o;
  };
  const out = walk(story);
  out.pace = 1;
  out.duration = out.seconds = story.seconds ?? out.duration;
  return out;
}

// Visual scenes: a stage and the actions each stage understands (engine/visual.js draws them).
export const STAGES = ["flow", "ring", "cells", "bars", "sequence", "bucket", "queue"];
const COMMON_ACTIONS = ["note", "mark", "readout"];
export const STAGE_ACTIONS = {
  flow: ["send", "show", "state", "meter", "count", "cut", ...COMMON_ACTIONS],
  ring: ["assign", "add", "remove", "vnodes", ...COMMON_ACTIONS],
  cells: ["fill", "set", "clear", ...COMMON_ACTIONS],
  bars: ["set", ...COMMON_ACTIONS],
  sequence: ["msg", ...COMMON_ACTIONS],
  bucket: ["request", "refill", ...COMMON_ACTIONS],
  queue: ["push", "work", ...COMMON_ACTIONS],
};
const ACTION_TYPES = [...new Set(Object.values(STAGE_ACTIONS).flat())];
// Keep in step with engine/icons.js.
export const ICON_NAMES = ["user", "users", "phone", "browser", "server", "database", "cache", "queue", "balancer", "globe", "cloud", "bucket",
  "worker", "service", "lock", "shield", "clock", "search", "model", "shard", "file", "message", "leader", "key", "bell"];

const str = { type: "string" };
const num = { type: "number" };
const strs = { type: "array", items: str };
const box = { type: "array", items: num, minItems: 4, maxItems: 4 };
const bool = { type: "boolean" };
const nums = { type: "array", items: num };
const oneOf = (...values) => ({ type: "string", enum: values });

const ACTION = {
  type: "object",
  additionalProperties: false,
  required: ["type"],
  properties: {
    type: { type: "string", enum: ACTION_TYPES },
    with: bool,
    keep: bool,
    from: str,
    to: str,
    spread: strs,
    n: num,
    back: bool,
    color: oneOf("ink", "accent", "pen"),
    label: str,
    node: str,
    state: oneOf("ok", "hot", "down", "new"),
    value: num,
    text: str,
    id: str,
    angle: num,
    per: num,
    mod: num,
    values: nums,
    cells: nums,
    group: num,
    style: oneOf("request", "reply", "lost"),
    mark: oneOf("circle", "cross", "check", "glow", "underline"),
    tone: oneOf("good", "bad", "neutral"),
  },
};

/** JSON Schema handed to `claude -p --json-schema`. Type-specific rules are checked in validate(). */
export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "scenes", "description", "hashtags"],
  properties: {
    title: str,
    description: str,
    hashtags: strs,
    scenes: {
      type: "array",
      minItems: 5,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type"],
        properties: {
          type: { type: "string", enum: SCENE_TYPES },
          duration: num,
          label: str,
          text: str,
          sub: str,
          headline: str,
          body: str,
          chip: str,
          caption: str,
          say: str,
          icon: { type: "string", enum: ICON_NAMES },
          follow: { type: "object", additionalProperties: false, required: ["label"], properties: { key: num, cell: num, label: str } },
          capacity: num,
          tokens: num,
          rate: str,
          workers: num,
          waiting: num,
          source: str,
          target: str,
          layout: { type: "string", enum: ["horizontal", "vertical", "ring", "panel", "full"] },
          nodes: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "label"],
              properties: { id: str, label: str, kind: str, icon: { type: "string", enum: ICON_NAMES }, hidden: bool, col: num, row: num, at: num, note: str },
            },
          },
          edges: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["from", "to"],
              properties: { from: str, to: str, label: str, at: num },
            },
          },
          marks: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["type"],
              properties: {
                type: { type: "string", enum: ["circle", "cross", "check", "note", "glow", "underline"] },
                node: str,
                region: str,
                box,
                text: str,
                color: { type: "string", enum: ["pen", "accent"] },
                at: num,
                until: num,
              },
            },
          },
          items: strs,
          numbered: { type: "boolean" },
          left: { type: "object", additionalProperties: false, properties: { title: str, items: strs, tone: { type: "string", enum: ["bad", "good", "neutral"] } } },
          right: { type: "object", additionalProperties: false, properties: { title: str, items: strs, tone: { type: "string", enum: ["bad", "good", "neutral"] } } },
          value: str,
          src: str,
          dir: str,
          trim: { type: "array", items: num, minItems: 2, maxItems: 2 },
          speed: num,
          url: str,
          stage: { type: "string", enum: STAGES },
          steps: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["do"], properties: { say: str, ask: str, askAt: str, caption: str, do: { type: "array", items: ACTION } } },
          },
          servers: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "angle"], properties: { id: str, label: str, angle: num } } },
          keys: num,
          load: bool,
          noun: str,
          cells: num,
          cellLabels: strs,
          cols: num,
          groups: strs,
          bars: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "value"], properties: { label: str, value: num, tone: oneOf("good", "bad", "neutral") } } },
          unit: str,
          scale: oneOf("linear", "log"),
          max: num,
          actors: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "label"], properties: { id: str, label: str, icon: { type: "string", enum: ICON_NAMES } } } },
        },
      },
    },
  },
};

const wordsIn = (s) => (s ? String(s).replace(/[*_]/g, "").split(/\s+/).filter(Boolean).length : 0);

/** Problems with a line that will be spoken (and shown word by word as it is). */
function speechErrs(text, where, max, errs) {
  if (text === undefined || text === null) return;
  if (typeof text !== "string" || !text.trim()) return errs.push(`${where}: is empty`);
  if (wordsIn(text) > max) errs.push(`${where}: ${wordsIn(text)} spoken words; at most ${max} (about ${Math.round(max / 2.5)} s)`);
  if (/[*_\/→←<>=~^|{}\[\]#@\\]/.test(text)) errs.push(`${where}: write it as it's spoken, with no symbols or emphasis marks (say "one over N", not "1/N")`);
}

/** Seconds a scene needs: enough to read it twice at a glance, plus time for what it draws. */
export function autoDuration(s) {
  const read = (n) => 1.2 + n * 0.27;
  switch (s.type) {
    case "hook": return clampDur(read(wordsIn(s.text) + wordsIn(s.sub)) + 0.4, 2.6, 6);
    case "title": return clampDur(read(wordsIn(s.headline) + wordsIn(s.sub)) + 0.8, 3, 6);
    case "text": return clampDur(read(wordsIn(s.headline) + wordsIn(s.body) * 0.7), 3, 8);
    case "diagram": {
      const n = (s.nodes || []).length, e = (s.edges || []).length, m = (s.marks || []).length;
      return clampDur(0.9 + wordsIn(s.headline) * 0.22 + n * 0.4 + e * 0.15 + m * 0.85 + wordsIn(s.caption) * 0.2 + 0.8, 4.5, 10);
    }
    case "list": return clampDur(1.2 + wordsIn(s.headline) * 0.22 + (s.items || []).reduce((a, i) => a + 0.75 + wordsIn(i) * 0.16, 0) + 0.6, 4, 9);
    case "compare": {
      const items = [...(s.left?.items || []), ...(s.right?.items || [])];
      return clampDur(1.4 + wordsIn(s.headline) * 0.22 + items.reduce((a, i) => a + 0.45 + wordsIn(i) * 0.13, 0) + 0.7, 4.5, 9);
    }
    case "stat": return clampDur(read(wordsIn(s.label) + wordsIn(s.sub)) + 1.2, 3, 6);
    case "image": case "video": case "footage": return clampDur(2 + wordsIn(s.headline) * 0.22 + wordsIn(s.caption) * 0.22 + (s.marks || []).length * 0.6, 4, 9);
    case "cta": return clampDur(read(wordsIn(s.headline) + wordsIn(s.sub)) + 1.5, 3.5, 6);
    case "visual": return timeVisual(structuredClone(s), estimated({ scenes: [s] }), 0);
    default: return 4;
  }
}
const clampDur = (d, a, b) => Math.round(Math.min(b, Math.max(a, d)) * 100) / 100;

// ── visual scenes: timing ────────────────────────────────────────────────────────────────────────
// Every step and action gets its own times here, and the engine only reads them: one source of truth.
const round = (x) => Math.round(x * 1000) / 1000;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const packetCount = (a) => Math.max(1, Math.min(8, Math.round(a.n || (a.spread && a.spread.length) || 1)));
const cellCount = (s) => (Array.isArray(s.cellLabels) && s.cellLabels.length ? s.cellLabels.length : Math.round(s.cells || 12));

/** Seconds an action's animation takes. */
function actionTime(a, s) {
  switch (a.type) {
    case "send": return 0.8 + 0.14 * (packetCount(a) - 1) + (a.back ? 0.75 : 0);
    case "show": return 0.7;
    case "state": return 0.65;
    case "meter": return 0.8;
    case "count": return 0.5;
    case "cut": return 0.8;
    case "assign": return 1.9;
    case "add": case "remove": return 2.0;
    case "vnodes": return 2.5;
    case "fill": return 1.0 + Math.min(0.7, 0.045 * cellCount(s));
    case "set": return s.stage === "bars" ? 1.2 : 0.8;
    case "clear": return 0.5;
    case "msg": return 0.9;
    case "request": return 1.1 + 0.32 * (clamp(Math.round(a.n || 1), 1, 10) - 1);
    case "refill": return 0.8 + 0.25 * (clamp(Math.round(a.n || 1), 1, 10) - 1);
    case "push": return 0.9 + 0.26 * (clamp(Math.round(a.n || 1), 1, 8) - 1);
    case "work": {
      // A worker holds one item at a time (about 1.05 s each), so beyond the first round takes wait for one.
      const n = clamp(Math.round(a.n || 1), 1, 8), W = clamp(Math.round(s.workers || 1), 1, 3);
      return 1.4 + 0.3 * (Math.min(n, W) - 1) + 1.1 * (Math.ceil(n / W) - 1);
    }
    case "note": return 0.9;
    case "mark": return 0.8;
    case "readout": return 0.6;
    default: return 0.6;
  }
}

/** Seconds the stage takes to build before the first step. */
function introTime(s) {
  switch (s.stage) {
    case "flow": { const v = (s.nodes || []).filter((n) => !n.hidden).length; return 0.5 + 0.24 * v + 0.06 * (s.edges || []).length; }
    case "ring": return 1.4 + 0.1 * (s.servers || []).length;
    case "cells": return 0.7 + 0.025 * cellCount(s);
    case "bars": return 1.0 + 0.12 * (s.bars || []).length;
    case "sequence": return 0.5 + 0.22 * (s.actors || []).length;
    case "bucket": return 1.3 + 0.07 * clamp(Math.round(s.tokens ?? s.capacity ?? 5), 0, 10);
    case "queue": return 1.2 + 0.08 * clamp(Math.round(s.waiting || 0), 0, 8) + 0.12 * clamp(Math.round(s.workers || 1), 1, 3);
    default: return 1;
  }
}

/**
 * Times a visual scene in place: s.intro = [start, end] of the stage build; each step gets start/end; each
 * action at/dur (sequential within a step unless it has `with: true`). Returns the scene's natural length.
 *
 * With narration (`voiceOf(id)` gives a line's { duration, words }), the voice sets the pace:
 * - the scene's own `say` plays while the stage builds, and the first step waits for it;
 * - a step's `ask` plays first, then a beat to think, then the actions start and its `say` describes them;
 * - a step lasts until both its animation has settled and its narration has finished.
 * Each spoken line gets { at, dur, words } (scene-relative): s.voice, st.askVoice, st.voice.
 * Without narration a step lasts until its animation has settled or its caption has been read.
 */
export function timeVisual(s, voiceOf = () => null, i = 0) {
  const lead = s.headline ? 0.65 : 0.3;
  s.intro = [lead, round(lead + introTime(s))];
  const built = s.intro[1] + 0.1; // the stage is drawn: actions can start
  const first = (s.steps || [])[0];
  const talks = !!(first && ((first.say && voiceOf(`s${i}.0`)) || (first.ask && voiceOf(`s${i}.0.ask`))));
  // With narration the first step can start talking while the stage draws itself; its actions still wait for it.
  let t = talks ? Math.min(built, lead + 0.45) : built;
  // Queue workers hold one item each for ITEM_SECONDS (the engine's take + finish), so work that runs together
  // with other work waits for them: track when each is free, assuming every take finds something waiting.
  const ITEM_SECONDS = 1.05;
  const free = s.stage === "queue" ? Array(clamp(Math.round(s.workers || 1), 1, 3)).fill(-Infinity) : [];
  const intro = s.say ? voiceOf(`s${i}`) : null;
  if (intro) {
    s.voice = line(lead - 0.2, intro);
    t = Math.max(t, s.voice.at + s.voice.dur + 0.2);
  }
  (s.steps || []).forEach((st, k) => {
    st.start = round(t);
    const ask = st.ask ? voiceOf(`s${i}.${k}.ask`) : null;
    let cursor = Math.max(t + 0.3, built);
    if (ask) {
      st.askVoice = line(t + 0.1, ask);
      cursor = st.askVoice.at + st.askVoice.dur + 0.85; // a beat to guess before the answer plays
    }
    st.act = round(cursor);
    let prevAt = cursor, end = cursor;
    for (const a of st.do || []) {
      a.at = round(a.with ? prevAt : cursor);
      a.dur = round(actionTime(a, s));
      prevAt = a.at;
      end = Math.max(end, a.at + a.dur);
      if (a.type === "work" && free.length) {
        for (let j = 0; j < clamp(Math.round(a.n || 1), 1, 8); j++) {
          const w = free.indexOf(Math.min(...free));
          free[w] = Math.max(a.at + 0.3 * j, free[w]) + ITEM_SECONDS;
          end = Math.max(end, free[w] + 0.1);
        }
      }
      cursor = end;
    }
    const said = st.say ? voiceOf(`s${i}.${k}`) : null;
    if (said) st.voice = line(ask ? st.act : t + 0.15, said);
    st.end = round(said || ask
      ? Math.max(end + 0.7, st.voice ? st.voice.at + st.voice.dur + 0.4 : 0, t + 1.3)
      : Math.max(end + 1.0, t + 1.3 + 0.26 * wordsIn(st.caption)));
    t = st.end;
  });
  const natural = round(t + 0.5);
  if (s.duration && Number(s.duration) > natural && (s.steps || []).length) {
    // a longer duration than needed lets the last step linger
    s.steps[s.steps.length - 1].end = round(Number(s.duration) - 0.5);
    return round(Number(s.duration));
  }
  return natural;
}
const line = (at, v) => ({ at: round(at), dur: round(v.duration), words: v.words || [] });

/** Length of a scene that isn't visual: long enough to read it, and to say its line if it has one. */
function sceneTime(s, voiceOf, i) {
  const v = s.say ? voiceOf(`s${i}`) : null;
  // narrated, the voice reads the main line, so less time is needed just to read
  const base = s.duration ? Number(s.duration) : autoDuration(s) * (v ? 0.75 : 1);
  if (!v) return base;
  s.voice = line(0.3, v);
  return round(Math.max(base, s.voice.at + s.voice.dur + (s.type === "cta" ? 1.0 : 0.55)));
}

/** voiceOf for estimates before anything is synthesized. */
const estimated = (sb) => {
  const text = new Map();
  (sb.scenes || []).forEach((s, i) => {
    if (s.say) text.set(`s${i}`, s.say);
    (s.type === "visual" ? s.steps || [] : []).forEach((st, k) => { if (st.ask) text.set(`s${i}.${k}.ask`, st.ask); if (st.say) text.set(`s${i}.${k}`, st.say); });
  });
  return (id) => (text.has(id) ? { duration: estimate(text.get(id)), words: [] } : null);
};

/**
 * Speeds a timed visual scene up (k < 1) or slows it down. Only these times scale: the engine's own animation
 * lengths (a key's walk, a packet's flight, the ring readout 1.3 s after a change) don't. That's safe while
 * MAX_NATURAL_SECONDS / MAX_SECONDS keeps k above about 0.85; raise MAX_NATURAL_SECONDS a lot and later steps
 * would start before earlier animations finish.
 */
function scaleVisual(s, k) {
  s.intro = s.intro.map((x) => round(x * k));
  for (const st of s.steps || []) {
    st.start = round(st.start * k);
    st.end = round(st.end * k);
    if (st.act !== undefined) st.act = round(st.act * k);
    for (const a of st.do || []) { a.at = round(a.at * k); a.dur = round(a.dur * k); }
  }
}


/** Assets the harness knows about (assets/assets.json describes them; files without an entry still count). */
export function listAssets() {
  const meta = fs.existsSync(path.join(ASSETS, "assets.json")) ? JSON.parse(fs.readFileSync(path.join(ASSETS, "assets.json"), "utf8")) : {};
  const files = fs.readdirSync(ASSETS).filter((f) => /\.(png|jpe?g|webp|svg|gif|mp4|mov|webm)$/i.test(f));
  return files.map((file) => ({ file, kind: /\.(mp4|mov|webm)$/i.test(file) ? "video" : "image", ...(meta[file] || {}) }));
}

/** Problems a person (or the planner) has to fix. An empty list means the storyboard can render. */
export function validate(sb) {
  const errs = [];
  if (!sb || typeof sb !== "object") return ["storyboard is not an object"];
  if (!Array.isArray(sb.scenes) || sb.scenes.length < 3) errs.push("scenes: need at least 3 scenes");
  if ((sb.scenes || []).length > 9) errs.push(`scenes: ${sb.scenes.length} is too many for a Short; merge or cut to 9 at most`);
  const all = JSON.stringify(sb.scenes || []);
  const uls = [...all.matchAll(/(?:^|[^\w])_([^_"]+)_(?![\w])/g)].map((m) => m[1]);
  if (uls.length > 1) errs.push(`use the _underline_ once in the whole short (found ${uls.length})`);
  uls.filter((u) => wordsIn(u) > 3).forEach((u) => errs.push(`_${u}_: underline at most 3 words, the key word or phrase`));
  [...all.matchAll(/\*([^*"]+)\*/g)].map((m) => m[1]).filter((e) => wordsIn(e) > 5).forEach((e) => errs.push(`*${e}*: accent at most 5 words`));
  const assets = new Set(listAssets().map((a) => a.file));
  (sb.scenes || []).forEach((s, i) => {
    const at = `scenes[${i}] (${s.type})`;
    if (!SCENE_TYPES.includes(s.type)) return errs.push(`${at}: unknown type`);
    if (s.duration !== undefined && s.duration !== null && !(typeof s.duration === "number" && Number.isFinite(s.duration) && s.duration > 0 && s.duration <= 59))
      errs.push(`${at}: "duration" must be a number of seconds above 0 and at most 59 (or left out, to time it to the narration); it is ${JSON.stringify(s.duration)}`);
    const needs = (k) => { if (!s[k] || (Array.isArray(s[k]) && !s[k].length)) errs.push(`${at}: needs "${k}"`); };
    const long = (k, max) => { if (s[k] && wordsIn(s[k]) > max) errs.push(`${at}: "${k}" has ${wordsIn(s[k])} words; keep it to ${max}`); };
    switch (s.type) {
      case "hook": needs("text"); long("text", 12); long("sub", 14); break;
      case "title": needs("headline"); long("headline", 10); long("sub", 14); break;
      case "text": needs("headline"); long("headline", 12); long("body", 26); break;
      case "diagram": {
        needs("nodes"); long("headline", 12); long("caption", 16);
        const ids = new Set((s.nodes || []).map((n) => n.id));
        if ((s.nodes || []).length > 6) errs.push(`${at}: at most 6 nodes fit a phone screen`);
        (s.edges || []).forEach((e, k) => { if (!ids.has(e.from) || !ids.has(e.to)) errs.push(`${at}: edges[${k}] names a node that isn't there`); });
        (s.marks || []).forEach((m, k) => { if (m.node && !ids.has(m.node)) errs.push(`${at}: marks[${k}] names a node that isn't there`); });
        (s.nodes || []).forEach((n, k) => { if (wordsIn(n.label) > 3) errs.push(`${at}: nodes[${k}] label "${n.label}" is long; 1–3 words`); });
        break;
      }
      case "list": needs("headline"); needs("items"); long("headline", 10); if ((s.items || []).length > 4) errs.push(`${at}: at most 4 items`); (s.items || []).forEach((it, k) => { if (wordsIn(it) > 9) errs.push(`${at}: items[${k}] is long; 9 words max`); }); break;
      case "compare": needs("headline"); if (!s.left?.items?.length || !s.right?.items?.length) errs.push(`${at}: needs left.items and right.items`); break;
      case "stat": needs("value"); needs("label"); break;
      case "image": case "video":
        needs("src");
        if (s.src && !assets.has(s.src) && !fs.existsSync(s.src)) errs.push(`${at}: "${s.src}" is not in assets/ (available: ${[...assets].join(", ") || "none"})`);
        long("headline", 12); long("caption", 16); break;
      case "footage": needs("dir"); if (s.dir && !fs.existsSync(path.join(s.dir, "meta.json"))) errs.push(`${at}: ${s.dir}/meta.json not found`); break;
      case "cta": needs("headline"); long("headline", 10); break;
      case "visual": validateVisual(s, at, errs, needs, long); break;
    }
    speechErrs(s.say, `${at} say`, s.type === "visual" ? 16 : s.type === "text" ? 30 : 24, errs);
  });
  if (!errs.length) {
    const est = estimated(sb), spoken = JSON.stringify(sb.scenes || []).includes('"say"');
    const natural = (sb.scenes || []).reduce((sum, s, i) => sum + (s.type === "visual" ? timeVisual(structuredClone(s), est, i) : sceneTime(structuredClone(s), est, i)), 0) / PACE;
    // Narration can't be squeezed. This estimate errs long, so it only stops a short that's clearly too long;
    // the real length is measured once the lines are synthesized (cli/plan's measure).
    const limit = spoken ? MAX_SECONDS + 6 : MAX_NATURAL_SECONDS;
    // Say how many words there are now and how many to aim for: a count is easier to hit than a number of seconds.
    const words = (sb.scenes || []).reduce((n, s) => n + wordsIn(s.say) + (s.steps || []).reduce((m, st) => m + wordsIn(st.say) + wordsIn(st.ask), 0), 0);
    const cut = Math.ceil((natural - MAX_SECONDS) * 2.6 * PACE);
    if (natural > limit) errs.push(spoken
      ? `with narration the short runs about ${natural.toFixed(0)} s; it must fit ${MAX_SECONDS} s. The narration ("say" and "ask") is ${words} words now: cut it to at most ${Math.max(60, words - cut)}, or cut a step or a scene`
      : `the short runs ${natural.toFixed(0)} s at a readable pace; a Short must fit ${MAX_SECONDS} s, so cut steps or a scene (each step is about 3–4 s)`);
  }
  return errs;
}


/**
 * How the storyboard tells its story, rather than whether it can render: the planner's plans must pass these
 * (plan.mjs); a storyboard you wrote yourself gets them as hints.
 */
export function styleNotes(sb, { narration = true } = {}) {
  const notes = [];
  if (narration) {
    const silent = [];
    (sb.scenes || []).forEach((sc, i) => {
      if (sc.type === "visual") (sc.steps || []).forEach((st, k) => { if (!st.say) silent.push(`scene ${i + 1} step ${k + 1}`); });
      else if (!sc.say) silent.push(`scene ${i + 1} (${sc.type})`);
    });
    if (silent.length) notes.push(`narrate everything: give a "say" line to ${silent.join(", ")}`);
    const asks = (sb.scenes || []).flatMap((sc) => (sc.steps || []).filter((st) => st.ask)).length;
    if (!asks) notes.push(`ask the viewer to predict at least once: give the step where the key thing happens an "ask" ("Which keys move?") so they guess before they see it`);
    if (asks > 3) notes.push(`${asks} "ask" questions; keep it to 1–3 so each one lands`);
    const said = JSON.stringify(sb.scenes || []).match(/"(?:say|ask)":"((?:[^"\\]|\\.)*)"/g) || [];
    const n = said.reduce((sum, m) => sum + wordsIn(m.replace(/^"(say|ask)":"|"$/g, "")), 0);
    if (n > 130) notes.push(`${n} spoken words is too many for under a minute with time to watch; aim for 95–120`);
    if (n && n < 70) notes.push(`${n} spoken words is thin; explain each step in a sentence (aim for 95–120 in all)`);
  }
  const types = (sb.scenes || []).map((s) => s.type);
  const visuals = types.filter((t) => t === "visual").length, wordy = types.filter((t) => ["text", "list", "compare"].includes(t)).length;
  if (types.length >= 5 && visuals < 3) notes.push(`show, don't tell: use at least 3 "visual" scenes (there are ${visuals}); turn a text, list or diagram scene into one`);
  if (wordy > 2) notes.push(`too much reading: ${wordy} text/list/compare scenes; keep at most 2 and show the rest as "visual" scenes`);
  if (types.includes("diagram")) notes.push(`a "diagram" is a still picture; use a "visual" flow scene instead, so requests can move through it`);
  return notes;
}

/** Problems in a visual scene: the stage's parts, its steps and each action's targets. */
function validateVisual(s, at, errs, needs, long) {
  if (!STAGES.includes(s.stage)) return errs.push(`${at}: "stage" must be one of ${STAGES.join(", ")}`);
  long("headline", 9); long("label", 4);
  const steps = s.steps || [];
  if (!steps.length) errs.push(`${at}: needs "steps" (1–4), each with what is said and what happens`);
  if (steps.length > 4) errs.push(`${at}: ${steps.length} steps; at most 4 (split it into two scenes)`);
  const ids = new Set();
  const has = (id) => ids.has(id);
  const addId = (id, what) => { if (id !== undefined && ids.has(id)) errs.push(`${at}: two ${what} are called "${id}"; ids must differ`); ids.add(id); };
  const allowed = STAGE_ACTIONS[s.stage];
  const nCells = Array.isArray(s.cellLabels) && s.cellLabels.length ? s.cellLabels.length : s.cells;
  switch (s.stage) {
    case "flow": {
      const nodes = s.nodes || [];
      if (nodes.length < 2 || nodes.length > 6) errs.push(`${at}: a flow needs 2–6 nodes (has ${nodes.length})`);
      nodes.forEach((n, k) => {
        if (!n.id) errs.push(`${at}: nodes[${k}] needs an id`);
        addId(n.id, "nodes");
        if (String(n.label || "").length > 14) errs.push(`${at}: node label "${n.label}" is long; 14 characters at most (it sits under an icon)`);
        if (n.icon && !ICON_NAMES.includes(n.icon)) errs.push(`${at}: node ${n.id} icon "${n.icon}" isn't one of ${ICON_NAMES.join(", ")}`);
      });
      const placed = nodes.filter((n) => n.col !== undefined || n.row !== undefined);
      if (placed.length && placed.length !== nodes.length) errs.push(`${at}: give every node col and row, or none`);
      if (nodes.some((n) => n.col > 2 || n.row > 2)) errs.push(`${at}: col and row go from 0 to 2 (a 3×3 grid at most)`);
      const cells = new Set(nodes.map((n) => `${n.col},${n.row}`));
      if (placed.length && cells.size < nodes.length) errs.push(`${at}: two nodes share a grid cell`);
      (s.edges || []).forEach((e, k) => { if (!has(e.from) || !has(e.to)) errs.push(`${at}: edges[${k}] ${e.from}→${e.to} names a node that isn't there`); if (wordsIn(e.label) > 2) errs.push(`${at}: edge label "${e.label}": 1–2 words`); });
      break;
    }
    case "ring": {
      const servers = s.servers || [];
      if (servers.length < 1 || servers.length > 5) errs.push(`${at}: a ring needs 1–5 servers`);
      const angles = [];
      servers.forEach((v) => { if (!v.id) errs.push(`${at}: every server needs an id`); addId(v.id, "servers"); angles.push(v.angle); });
      servers.forEach((v) => { if (String(v.label || v.id).length > 3) errs.push(`${at}: server label "${v.label || v.id}" must be 1–3 characters (it sits inside a small chip), like "A" or "S1"`); });
      if (s.keys !== undefined && (s.keys < 6 || s.keys > 24)) errs.push(`${at}: keys must be 6–24`);
      steps.flatMap((st) => st.do || []).filter((a) => a.type === "add").forEach((a) => { angles.push(a.angle); if (String(a.label || a.id || "").length > 3) errs.push(`${at}: added server label "${a.label || a.id}" must be 1–3 characters`); });
      angles.forEach((a, k) => {
        if (typeof a !== "number" || a < 0 || a >= 360) errs.push(`${at}: server angles are degrees clockwise from the top, 0–359 (got ${a})`);
        angles.slice(k + 1).forEach((b) => { const dd = Math.abs(a - b) % 360; if (Math.min(dd, 360 - dd) < 20) errs.push(`${at}: servers at ${a}° and ${b}° are too close; keep 20° apart`); });
      });
      break;
    }
    case "cells": {
      const n = Array.isArray(s.cellLabels) && s.cellLabels.length ? s.cellLabels.length : s.cells;
      if (!n || n < 2 || n > 24) errs.push(`${at}: cells needs "cells" (2–24) or "cellLabels"`);
      if (s.cells && s.cellLabels && s.cellLabels.length && s.cellLabels.length !== s.cells) errs.push(`${at}: cellLabels has ${s.cellLabels.length} labels but cells is ${s.cells}`);
      (s.cellLabels || []).forEach((l) => { if (String(l).length > 5) errs.push(`${at}: cell label "${l}" is long; 5 characters at most`); });
      if ((s.groups || []).length > 6) errs.push(`${at}: at most 6 groups`);
      (s.groups || []).forEach((g) => { if (wordsIn(g) > 2) errs.push(`${at}: group name "${g}": 1–2 words`); });
      break;
    }
    case "bars": {
      const bars = s.bars || [];
      if (bars.length < 2 || bars.length > 5) errs.push(`${at}: bars needs 2–5 bars`);
      bars.forEach((b) => { addId(b.label, "bars"); if (String(b.label || "").length > 14) errs.push(`${at}: bar label "${b.label}" is long; 14 characters at most`); if (!Number.isFinite(b.value) || b.value < 0) errs.push(`${at}: bar "${b.label}" needs a value of 0 or more`); });
      if (s.scale === "log" && bars.some((b) => b.value <= 0)) errs.push(`${at}: a log scale needs values above 0`);
      break;
    }
    case "sequence": {
      const actors = s.actors || [];
      if (actors.length < 2 || actors.length > 4) errs.push(`${at}: a sequence needs 2–4 actors`);
      actors.forEach((a) => {
        if (!a.id) errs.push(`${at}: every actor needs an id`);
        addId(a.id, "actors");
        if (String(a.label || "").length > 14) errs.push(`${at}: actor label "${a.label}" is long; 14 characters at most`);
        if (a.icon && !ICON_NAMES.includes(a.icon)) errs.push(`${at}: actor ${a.id} icon "${a.icon}" isn't one of ${ICON_NAMES.join(", ")}`);
      });
      const msgs = steps.flatMap((st) => st.do || []).filter((a) => a.type === "msg").length;
      if (msgs > 7) errs.push(`${at}: ${msgs} messages; at most 7 fit`);
      break;
    }
    case "bucket": {
      if (!Number.isInteger(s.capacity) || s.capacity < 1 || s.capacity > 10) errs.push(`${at}: a bucket needs "capacity": how many tokens it holds, a whole number 1–10`);
      if (s.tokens !== undefined && !(Number.isInteger(s.tokens) && s.tokens >= 0 && s.tokens <= (s.capacity || 10))) errs.push(`${at}: "tokens" (how many it starts with) is a whole number from 0 to the capacity`);
      if (s.rate !== undefined && wordsIn(s.rate) > 5) errs.push(`${at}: rate "${s.rate}" is long; a short note like "+1 token a second"`);
      ["source", "target", "bucket", "gate", s.source, s.target].filter(Boolean).forEach((id) => ids.add(id));
      const reqs = steps.flatMap((st) => st.do || []).filter((a) => a.type === "request").reduce((n, a) => n + (a.n || 1), 0);
      if (reqs > 24) errs.push(`${at}: ${reqs} requests in all; at most 24 read clearly`);
      break;
    }
    case "queue": {
      if (!Number.isInteger(s.capacity) || s.capacity < 2 || s.capacity > 8) errs.push(`${at}: a queue needs "capacity": how many items it holds, a whole number 2–8`);
      if (s.workers !== undefined && !(Number.isInteger(s.workers) && s.workers >= 1 && s.workers <= 3)) errs.push(`${at}: "workers" is 1–3`);
      if (s.waiting !== undefined && !(Number.isInteger(s.waiting) && s.waiting >= 0 && s.waiting <= (s.capacity || 8))) errs.push(`${at}: "waiting" (items already queued) is a whole number from 0 to the capacity`);
      ["source", "queue", "target", "workers", s.source, s.target].filter(Boolean).forEach((id) => ids.add(id));
      const pushed = steps.flatMap((st) => st.do || []).filter((a) => a.type === "push").reduce((n, a) => n + (a.n || 1), 0);
      if (pushed > 20) errs.push(`${at}: ${pushed} items pushed in all; at most 20 read clearly`);
      break;
    }
  }
  for (const k of ["source", "target"]) if (s[k] !== undefined && String(s[k]).length > 12) errs.push(`${at}: ${k} "${s[k]}" is long; 12 characters at most (it sits under an icon)`);
  if (s.follow) {
    const f = s.follow;
    if (!["ring", "cells"].includes(s.stage)) errs.push(`${at}: "follow" works on ring and cells stages`);
    else if (s.stage === "ring" && !(Number.isInteger(f.key) && f.key >= 0 && f.key < Math.round(s.keys || 12))) errs.push(`${at}: follow.key is a key number 0–${Math.round(s.keys || 12) - 1}`);
    else if (s.stage === "cells" && !(Number.isInteger(f.cell) && f.cell >= 0 && f.cell < (nCells || 0))) errs.push(`${at}: follow.cell is a cell number 0–${(nCells || 1) - 1}`);
    const idx = s.stage === "ring" ? f.key : f.cell;
    // On labelled cells the viewer sees the label ("12"), so that number is the one a label may use.
    const shownNum = s.stage === "cells" && Array.isArray(s.cellLabels) && s.cellLabels.length ? Number((String(s.cellLabels[idx] ?? "").match(/-?\d+/) || [])[0]) : idx;
    const shown = Number.isFinite(shownNum) ? shownNum : idx;
    if (!String(f.label || "").trim()) errs.push(`${at}: follow needs a "label" (1–3 words, like "your cart")`);
    else if (wordsIn(f.label) > 3) errs.push(`${at}: follow.label "${f.label}" is long; 1–3 words, like "your cart"`);
    // Viewers do the maths: "user 42" on key 3 reads as key 42, and 42 mod 4 isn't where the picture puts it.
    else if ((String(f.label).match(/\d+/g) || []).some((x) => Number(x) !== shown)) errs.push(`${at}: follow.label "${f.label}" has a number that isn't its ${s.stage === "ring" ? "key" : "cell"} (${shown}); viewers will do the maths with it. Use a name ("your cart") or "key ${shown}"`);
  }
  let assigned = false, vnodes = 0, fills = 0;
  const onRing = new Set((s.servers || []).map((v) => v.id)); // ring servers still there, step by step
  const hidden = new Set((s.nodes || []).filter((n) => n.hidden).map((n) => n.id)); // flow nodes not shown yet
  const MAX_RING_POINTS = 12; // server chips need about 25° each on the smallest ring
  steps.forEach((st, k) => {
    const where = `${at} step ${k + 1}`;
    if (!st.caption && !st.say) errs.push(`${where}: needs "say" (what the narrator says) or a caption`);
    speechErrs(st.say, `${where} say`, 24, errs);
    if (st.ask !== undefined) {
      speechErrs(st.ask, `${where} ask`, 9, errs);
      if (!/\?\s*$/.test(String(st.ask))) errs.push(`${where} ask: it's a question for the viewer, so end it with "?"`);
      if (!st.say) errs.push(`${where}: an "ask" needs a "say" to answer it`);
    }
    if (st.caption && wordsIn(st.caption) > 10) errs.push(`${where}: caption has ${wordsIn(st.caption)} words; at most 10 (let the picture explain)`);
    const acts = st.do || [];
    if (!acts.length) errs.push(`${where}: "do" is empty; every step should change the picture`);
    if (acts.length > 4) errs.push(`${where}: ${acts.length} actions; at most 4 per step`);
    acts.forEach((a, j) => {
      const w = `${where} action ${j + 1} (${a.type})`;
      if (!allowed.includes(a.type)) return errs.push(`${w}: a ${s.stage} stage understands ${allowed.join(", ")}`);
      const needId = (k2, label = k2) => {
        if (!a[k2]) return errs.push(`${w}: needs "${label}"`);
        if (!has(a[k2])) return errs.push(`${w}: "${a[k2]}" isn't on the stage (${[...ids].join(", ")})`);
        if (a.type !== "show" && hidden.has(a[k2])) errs.push(`${w}: "${a[k2]}" is hidden until a "show" action; show it first (an earlier action or step)`);
      };
      const inCells = () => (a.cells || []).forEach((c) => { if (!Number.isInteger(c) || c < 0 || c >= nCells) errs.push(`${w}: cell ${c} is out of range 0–${nCells - 1}`); });
      switch (a.type) {
        case "send": {
          needId("from");
          const targets = a.spread && a.spread.length ? a.spread : a.to ? [a.to] : [];
          if (!targets.length) errs.push(`${w}: needs "to" (or "spread": [ids])`);
          targets.forEach((to) => {
            if (!has(to)) return errs.push(`${w}: "${to}" isn't on the stage`);
            if (hidden.has(to)) errs.push(`${w}: "${to}" is hidden until a "show" action; show it first (an earlier action or step)`);
            const linked = (s.edges || []).some((e) => (e.from === a.from && e.to === to) || (e.from === to && e.to === a.from));
            if (!linked) errs.push(`${w}: there's no edge between ${a.from} and ${to}; packets travel along edges`);
          });
          if (a.n !== undefined && (a.n < 1 || a.n > 8)) errs.push(`${w}: n is 1–8 packets`);
          break;
        }
        case "show": needId("node"); if (a.node && !(s.nodes || []).find((n) => n.id === a.node)?.hidden) errs.push(`${w}: only a node with "hidden": true can be shown`); hidden.delete(a.node); break;
        case "state": needId("node"); if (!a.state) errs.push(`${w}: needs "state": ok, hot, down or new`); break;
        case "meter": needId("node"); if (typeof a.value !== "number" || a.value < 0 || a.value > 1) errs.push(`${w}: "value" is 0–1 (how full)`); break;
        case "count": needId("node"); if (!a.text && a.value === undefined) errs.push(`${w}: needs "text" (a short number like "3" or "12k")`); else if (String(a.text ?? a.value).length > 4) errs.push(`${w}: badge text is 4 characters at most`); break;
        case "cut": needId("from"); needId("to"); if (!(s.edges || []).some((e) => (e.from === a.from && e.to === a.to) || (e.from === a.to && e.to === a.from))) errs.push(`${w}: there's no edge between ${a.from} and ${a.to} to cut`); break;
        case "assign": assigned = true; break;
        case "add":
          if (!assigned) errs.push(`${w}: "assign" the keys in an earlier step first, so the move can be counted`);
          if (!a.id) errs.push(`${w}: needs "id"`); else if (has(a.id)) errs.push(`${w}: "${a.id}" is already on the ring`); else { ids.add(a.id); onRing.add(a.id); }
          break;
        case "remove":
          if (!assigned) errs.push(`${w}: "assign" the keys first`);
          needId("id");
          if (a.id && has(a.id) && !onRing.has(a.id)) errs.push(`${w}: "${a.id}" was already removed`);
          else if (onRing.delete(a.id) && !onRing.size) errs.push(`${w}: that removes the last server; keep at least one`);
          break;
        case "vnodes": {
          if (!assigned) errs.push(`${w}: "assign" the keys first`);
          if (++vnodes > 1) errs.push(`${w}: use vnodes once`);
          if (a.per !== undefined && (!Number.isInteger(a.per) || a.per < 2 || a.per > 4)) errs.push(`${w}: per is 2–4 points per server`);
          const points = onRing.size * (a.per ?? 3);
          if (points > MAX_RING_POINTS) errs.push(`${w}: ${onRing.size} servers × ${a.per ?? 3} points is ${points}; at most ${MAX_RING_POINTS} fit on the ring (fewer servers or a lower "per")`);
          break;
        }
        case "fill": {
          fills++;
          const n = Array.isArray(s.cellLabels) && s.cellLabels.length ? s.cellLabels.length : s.cells;
          if (a.mod === undefined && !(a.values && a.values.length)) errs.push(`${w}: needs "mod" (owner = key mod N, computed) or "values" (one group per cell)`);
          if (a.mod !== undefined && (a.mod < 1 || a.mod > 6 || !Number.isInteger(a.mod))) errs.push(`${w}: mod is a whole number 1–6`);
          if (a.values && a.values.length && a.values.length !== n) errs.push(`${w}: values has ${a.values.length} entries for ${n} cells`);
          if ((a.values || []).some((v) => v !== null && !(Number.isInteger(v) && v >= 0 && v <= 5))) errs.push(`${w}: each value is a group number 0–5 (or null for empty)`);
          if (a.label && String(a.label).length > 18) errs.push(`${w}: label "${a.label}" is long; it's a short rule like "key mod 3"`);
          break;
        }
        case "set":
          if (s.stage === "bars") {
            if (!a.values || a.values.length !== (s.bars || []).length) errs.push(`${w}: "values" needs one number per bar (${(s.bars || []).length})`);
            else if (a.values.some((v) => !Number.isFinite(v) || v < 0 || (s.scale === "log" && v <= 0))) errs.push(`${w}: bar values are numbers of 0 or more (above 0 on a log scale)`);
          }
          else {
            if (!a.cells || !a.cells.length) errs.push(`${w}: needs "cells": [indices]`);
            inCells();
            if (a.group === undefined && a.text === undefined) errs.push(`${w}: needs "group" or "text"`);
            if (a.group !== undefined && a.group !== null && !(Number.isInteger(a.group) && a.group >= 0 && a.group <= 5)) errs.push(`${w}: group is a number 0–5`);
          }
          break;
        case "request": case "refill": if (a.n !== undefined && !(Number.isInteger(a.n) && a.n >= 1 && a.n <= 10)) errs.push(`${w}: n is a whole number 1–10`); break;
        case "push": case "work": if (a.n !== undefined && !(Number.isInteger(a.n) && a.n >= 1 && a.n <= 8)) errs.push(`${w}: n is a whole number 1–8`); break;
        case "msg": needId("from"); needId("to"); if (!a.text) errs.push(`${w}: needs "text"`); else if (wordsIn(a.text) > 4) errs.push(`${w}: message "${a.text}" is long; 1–4 words`); break;
        case "note":
          if (!a.text) errs.push(`${w}: needs "text"`); else if (wordsIn(a.text) > 4) errs.push(`${w}: note "${a.text}" is long; 1–4 handwritten words`);
          if (s.stage === "cells") { if (!a.cells || !a.cells.length) errs.push(`${w}: on cells, point at "cells": [indices]`); inCells(); } else needId("node");
          break;
        case "mark":
          if (!a.mark) errs.push(`${w}: needs "mark": circle, cross, check, glow or underline`);
          if (a.text && wordsIn(a.text) > 4) errs.push(`${w}: note "${a.text}" is long; 1–4 words`);
          if (s.stage === "cells") { if (!a.cells || !a.cells.length) errs.push(`${w}: on cells, point at "cells": [indices]`); inCells(); } else needId("node");
          break;
        case "readout": if (!a.text) errs.push(`${w}: needs "text"`); else if (wordsIn(a.text) > 6) errs.push(`${w}: readout "${a.text}" is long; 6 words at most`); break;
      }
    });
  });
  if (s.stage === "cells" && !fills && !steps.some((st) => (st.do || []).some((a) => a.type === "set"))) errs.push(`${at}: a cells stage should "fill" or "set" something`);
}

/**
 * Fill in timing (start, duration). With narration (`voice`: Map id → { duration, words } from voice.mjs) the
 * voice can't be sped up, so nothing is squeezed: a short that runs over MAX_SECONDS is marked `over` for the
 * caller to cut. Without narration it is squeezed to fit.
 */
export function schedule(sb, voice = null) {
  const voiceOf = voice && voice.size ? (id) => voice.get(id) || null : () => null;
  const scenes = structuredClone(sb.scenes).map((s, i) => {
    s.duration = s.type === "visual" ? timeVisual(s, voiceOf, i) : sceneTime(s, voiceOf, i);
    return s;
  });
  let total = scenes.reduce((a, s) => a + s.duration, 0);
  const narrated = voice && voice.size > 0;
  if (total / PACE > MAX_SECONDS && !narrated) {
    const k = (MAX_SECONDS * PACE) / total; // squeeze the timeline so it plays in MAX_SECONDS at this pace
    scenes.forEach((s) => {
      const d = Math.round(Math.max(2.4, s.duration * k) * 100) / 100;
      if (s.type === "visual") scaleVisual(s, d / s.duration);
      s.duration = d;
    });
    total = scenes.reduce((a, s) => a + s.duration, 0);
  }
  let t = 0;
  for (const s of scenes) {
    s.start = Math.round(t * 1000) / 1000;
    t += s.duration;
  }
  const seconds = Math.round((t / PACE) * 1000) / 1000; // as it plays
  const story = { ...sb, scenes, duration: Math.round(t * 1000) / 1000, seconds, pace: PACE, narrated };
  if (narrated && seconds > MAX_SECONDS) story.over = Math.round((seconds - MAX_SECONDS) * 10) / 10;
  return story;
}
