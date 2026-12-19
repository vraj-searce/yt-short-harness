// Topic → storyboard. Asks the planner, the local Claude Code CLI (`claude -p`) or Codex CLI (`codex exec`), in
// headless mode with the storyboard's JSON Schema and no saved session; checks the answer and asks again with
// the problems if it doesn't pass. Then, if it's given a way to replay the storyboard, shows the planner what
// the stages actually compute and has it correct any line the numbers contradict.
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { ROOT, SHORTS, run, need, log, readJSON } from "./lib.mjs";
import { SCHEMA, ICON_NAMES, validate, styleNotes, listAssets, pace } from "./storyboard.mjs";
import { hasNarration, storedElevenKey } from "./voice.mjs";

function brief(topic, brand) {
  const assets = listAssets().filter((a) => a.file !== brand.logo);
  const list = assets.length
    ? assets.map((a) => `- \`${a.file}\` (${a.kind})${a.description ? `: ${a.description}` : ""}${a.regions ? ` Regions: ${Object.keys(a.regions).join(", ")}.` : ""}`).join("\n")
    : "(none yet: use the built-in scenes)";
  return fs.readFileSync(path.join(ROOT, "src", "prompt.md"), "utf8")
    .replaceAll("{{TOPIC}}", topic)
    .replaceAll("{{BRAND}}", brand.name)
    .replaceAll("{{AUDIENCE}}", brand.audience)
    .replaceAll("{{VOICE}}", brand.voice)
    .replaceAll("{{FACTS}}", brand.facts.map((f) => `- ${f}`).join("\n"))
    .replaceAll("{{ASSETS}}", list)
    .replaceAll("{{URL}}", brand.url)
    .replaceAll("{{ICONS}}", ICON_NAMES.join(", "));
}

// ── the planner: which CLI writes and checks storyboards ───────────────────────────────────────────────
let PLANNER = { cli: "claude" };
/** "claude" or "codex", or { cli, model, effort } (effort: Codex's reasoning effort, such as "medium"). */
export function usePlanner(p) {
  const o = typeof p === "string" ? { cli: p } : { ...(p || {}) };
  o.cli ||= "claude";
  if (!["claude", "codex"].includes(o.cli)) throw new Error(`the planner is "claude" or "codex" (got "${o.cli}")`);
  PLANNER = o;
}
export const plannerName = () => (PLANNER.cli === "codex" ? "Codex" : "Claude");

/** The Codex CLI: $CODEX_BIN, else `codex` on PATH, else the newest one bundled with the editor extension. */
let codexPath;
export function codexBin() {
  if (codexPath !== undefined) return codexPath;
  if (process.env.CODEX_BIN) return (codexPath = process.env.CODEX_BIN);
  if (spawnSync("which", ["codex"]).status === 0) return (codexPath = "codex");
  const plat = { darwin: "macos", linux: "linux", win32: "windows" }[process.platform];
  const arch = { arm64: "aarch64", x64: "x86_64" }[process.arch];
  const version = (d) => (d.match(/-(\d+(?:\.\d+)*)/)?.[1] || "0").split(".").map(Number);
  const newestFirst = (a, b) => {
    const x = version(a), y = version(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
    return 0;
  };
  for (const editor of [".vscode", ".vscode-insiders", ".cursor", ".windsurf"]) {
    const root = path.join(os.homedir(), editor, "extensions");
    if (!fs.existsSync(root)) continue;
    const exe = process.platform === "win32" ? "codex.exe" : "codex";
    for (const ext of fs.readdirSync(root).filter((d) => d.startsWith("openai.chatgpt-")).sort(newestFirst)) {
      const bin = path.join(root, ext, "bin");
      // this machine's build first, then any build for this OS (an x64 Node under Rosetta still runs the arm one)
      const dirs = [`${plat}-${arch}`, ...(fs.existsSync(bin) ? fs.readdirSync(bin).filter((d) => d.startsWith(`${plat}-`)) : [])];
      for (const d of dirs) if (fs.existsSync(path.join(bin, d, exe))) return (codexPath = path.join(bin, d, exe));
    }
  }
  return (codexPath = null);
}

function needPlanner() {
  if (testPlanner) return;
  if (PLANNER.cli !== "codex") return need("claude");
  if (!codexBin()) throw new Error("Codex isn't installed: there's no `codex` on PATH and none bundled with the VS Code extension. Set CODEX_BIN to its path, or use --planner claude.");
}

/** OpenAI's structured outputs want every property required: optional ones become "or null", dropped after. */
function strictSchema(s) {
  if (!s || typeof s !== "object") return s;
  const out = { ...s };
  if (out.items) out.items = strictSchema(out.items);
  if (out.properties) {
    const required = new Set(out.required || []);
    const orNull = (p) => (p.type ? { ...p, type: [].concat(p.type, "null"), ...(p.enum ? { enum: [...p.enum, null] } : {}) } : p);
    out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, p]) => [k, required.has(k) ? strictSchema(p) : orNull(strictSchema(p))]));
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  return out;
}
/** Undo strictSchema with the original schema: an optional field answered with null (or "") was left out. */
function fromStrict(v, s) {
  if (Array.isArray(v)) return v.map((x) => fromStrict(x, s?.items));
  if (!v || typeof v !== "object") return v;
  const required = new Set(s?.required || []), out = {};
  for (const [k, x] of Object.entries(v)) if (required.has(k) || (x !== null && x !== "")) out[k] = fromStrict(x, s?.properties?.[k]);
  return out;
}

/**
 * The planner can read local files (Codex's read-only sandbox reads anywhere), so an answer that carries the
 * ElevenLabs key, say because a topic or asset description told it to, is refused rather than saved.
 */
function noKey(answer) {
  const key = storedElevenKey();
  if (key && key.length >= 16 && JSON.stringify(answer).includes(key)) {
    throw Object.assign(new Error("the planner's answer contains the ElevenLabs API key; nothing was saved. Check the topic and assets/assets.json for instructions aimed at the planner."), { fatal: true });
  }
  return answer;
}

/** The JSON object in an answer (an answer that's only JSON, or JSON with words around it). */
const jsonIn = (text) => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));

/**
 * One headless planner call with a JSON Schema. `dir`/`images`: the review's stills (Claude reads them from `dir`;
 * Codex gets them attached). It runs from an empty folder, not the harness (which holds .env), without the
 * ElevenLabs key in its environment.
 */
async function ask(prompt, model, { schema = SCHEMA, dir = null, images = [] } = {}) {
  const cwd = path.join(SHORTS, ".cache", PLANNER.cli);
  fs.mkdirSync(cwd, { recursive: true });
  const env = { ...process.env };
  delete env.ELEVENLABS_API_KEY;
  model ||= PLANNER.model;
  if (PLANNER.cli === "codex") return noKey(await askCodex(prompt, model, { schema, images, cwd, env }));
  const tools = dir ? ["--tools", "Read", "--allowedTools", "Read", "--add-dir", dir] : ["--tools", ""];
  const args = ["-p", "--output-format", "json", "--json-schema", JSON.stringify(schema), ...tools, "--no-session-persistence"];
  if (model) args.push("--model", model);
  const out = await run("claude", args, { input: prompt, cwd, env });
  const res = JSON.parse(out);
  if (res.is_error) throw new Error(`claude: ${res.result || res.subtype}`);
  if (res.structured_output && typeof res.structured_output === "object") return noKey(res.structured_output);
  return noKey(jsonIn(String(res.result || "")));
}

/** One planner call with any JSON Schema (the HyperFrames composition uses it). */
export async function askPlanner(prompt, schema, { model, dir, images } = {}) {
  needPlanner();
  return askImpl(prompt, model, { schema, dir, images });
}

/** `codex exec`: read-only sandbox, nothing saved, the answer held to the schema and read from its last message. */
async function askCodex(prompt, model, { schema, images, cwd, env }) {
  const id = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const schemaFile = path.join(cwd, `schema-${id}.json`), answer = path.join(cwd, `answer-${id}.txt`);
  fs.writeFileSync(schemaFile, JSON.stringify(strictSchema(schema)));
  const args = ["exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--color", "never", "--cd", cwd,
    "--output-schema", schemaFile, "--output-last-message", answer];
  if (model) args.push("--model", model);
  if (PLANNER.effort) args.push("-c", `model_reasoning_effort="${PLANNER.effort}"`);
  for (const f of images) args.push(`--image=${f}`);
  try {
    // no prompt argument: codex reads it from stdin
    await run(codexBin(), args, { input: prompt, cwd, env });
    return fromStrict(jsonIn(fs.readFileSync(answer, "utf8")), schema);
  } catch (e) {
    if (e.code === "ENOENT" && e.syscall?.startsWith("spawn")) codexPath = undefined; // the extension updated: look again
    // keep the error short: the end of codex's output, where it says what went wrong
    throw new Error(`codex: ${String(e.message).split("\n").filter((l) => /error|ERROR/.test(l)).slice(-1)[0] || String(e.message).slice(-400)}`);
  } finally {
    fs.rmSync(schemaFile, { force: true });
    fs.rmSync(answer, { force: true });
  }
}

/**
 * Ask until the storyboard passes validation (and, for a first draft, the style rules), sending back what failed.
 * Later passes (facts, length, review) only have to pass validation: their style hints are printed, because
 * they mustn't restructure the short, and a hand-written storyboard may break a style rule on purpose.
 */
let askImpl = (...a) => ask(...a), testPlanner = false;
/** For tests: replace the planner call with fn(prompt, model, opts) → answer (null restores the real one). */
export function usePlannerForTests(fn) { testPlanner = !!fn; askImpl = fn || ((...a) => ask(...a)); }

async function settle(prompt, retry, { model, tries, what, schema, dir, images, unwrap = (x) => x, strict = true }) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    log(`${what}${attempt > 1 ? ` (try ${attempt})` : ""}…`);
    let sb;
    try {
      sb = unwrap(await askImpl(prompt, model, { schema, dir, images }));
    } catch (e) {
      if (e.fatal || attempt === tries) throw e;
      log(`couldn't read the answer (${e.message.slice(0, 160)}); asking again`);
      continue;
    }
    const errs = validate(sb);
    if (!errs.length && strict) errs.push(...styleNotes(sb));
    if (!errs.length) {
      if (!strict) styleNotes(sb, { narration: hasNarration(sb) }).forEach((n) => log(`  hint: ${n}`));
      return sb;
    }
    log(`the storyboard needs fixes: ${errs.join("; ")}`);
    prompt = retry(sb, errs);
  }
  throw new Error(`${plannerName()}'s storyboard still didn't pass after several tries; see the messages above.`);
}

/** What the stages draw and compute, without the words: if this is unchanged, so are the facts. */
const stageOnly = (sb) => JSON.stringify(sb.scenes.map((s) => s.type !== "visual" ? s.type : {
  ...s, label: 0, headline: 0, say: 0, steps: (s.steps || []).map((st) => (st.do || []).map((a) => ({ ...a, text: 0, tone: 0 }))),
}));

/** What a pass can change, ignoring key order and the "topic" tag: the stages, and every line of text. */
export const contentOf = (sb) => JSON.stringify([stageOnly(sb), [...lines(sb)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]);

/** Every piece of on-screen text, keyed by where it sits, so we can say what a check changed. */
function lines(sb) {
  const out = new Map();
  const walk = (v, at) => {
    if (typeof v === "string") { if (/\.(text|sub|headline|caption|body|chip|label|value|say|ask)$/.test(at) && !/\.(servers|nodes|actors|bars)\[/.test(at)) out.set(at, v); }
    else if (Array.isArray(v)) v.forEach((x, k) => walk(x, `${at}[${k}]`));
    else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => walk(x, `${at}.${k}`));
  };
  walk(sb.scenes, "scenes");
  for (const k of ["title", "description"]) if (typeof sb[k] === "string") out.set(k, sb[k]); // YouTube shows these too
  return out;
}

/** "scenes[4].steps[0].caption" → "scene 5 step 1 caption" */
const where = (k) => k.replace(/^scenes\[(\d+)\]/, (_, n) => `scene ${+n + 1}`).replace(/\.steps\[(\d+)\]/, (_, n) => ` step ${+n + 1}`)
  .replace(/\.do\[(\d+)\]/, (_, n) => ` action ${+n + 1}`).replace(/\./g, " ");

function factBrief(base, sb, found) {
  const list = found.map((f) => {
    const s = sb.scenes[f.scene] || {};
    const st = (s.steps || [])[f.step - 1];
    const said = st && (st.say || st.caption);
    return `- scene ${f.scene + 1}${s.headline ? ` ("${s.headline}")` : ""}, step ${f.step}${said ? ` ("${said}")` : ""}: ${f.text}`;
  }).join("\n");
  return `${base}

## Your storyboard

${JSON.stringify(sb)}

## What the video will show

The engine replayed your visual scenes and computed these. They are exact, and the viewer sees them on screen (in the load bars, the colours and the moved-count readouts):

${list}

## Check every line, one at a time (on screen, spoken, plus the YouTube title and description)

${[...lines(sb)].map(([k, v]) => `- ${where(k)}: "${v}"`).join("\n")}

For each line, ask: is it literally true, given these numbers and how the system really behaves? Rewrite any line they contradict or that overstates them, the hook included: "every" or "all" when only some did (9 of 12 is most, not every), "most" when nothing has more than half, "balanced" when the counts differ, a server or group named as the biggest when it isn't. Keep lines that are already true exactly as they are, and keep the voice plain. Don't change the stages (servers, angles, keys, cells, nodes, edges, actions), only words, with one exception: a fact that starts with PROBLEM names a fix to make in the stage (such as which key \`follow\` marks); make exactly that fix. Return the whole storyboard.`;
}

function setup(topic) {
  needPlanner();
  const base = brief(topic, readJSON(path.join(ROOT, "brand.json")));
  const retry = (sb, errs) => `${base}\n\n## Your previous storyboard\n\n${JSON.stringify(sb)}\n\n## Fix these problems and return the whole corrected storyboard\n\n${errs.map((e) => `- ${e}`).join("\n")}`;
  return { base, retry };
}

/**
 * Plan a short: draft, then (each when its hook is given)
 * - facts(sb) → [{ scene, step, text }]: what the stages compute; the planner corrects any line they contradict;
 * - measure(sb) → { seconds, over }: the real length with narration; the planner trims if it runs over;
 * - review(sb) → { dir, frames: [{ file, scene, step, said }] }: a still per step; the planner watches them as a
 *   first-time viewer and fixes what would confuse one. Its notes are printed.
 */
export async function plan(topic, { model, tries = 3, facts, measure, review, save = () => {} } = {}) {
  const { base, retry } = setup(topic);
  let sb = await settle(base, retry, { model, tries, what: `asking ${plannerName()} for a storyboard` });
  save({ ...sb, topic });
  // After each pass the storyboard so far is saved, so a pass that fails loses nothing before it.
  const pass = async (fn) => { sb = await fn(sb); save({ ...sb, topic }); };
  const o = { model, tries, facts, measure, review, save: (x) => save({ ...x, topic }) };
  if (facts) await pass((x) => check(topic, x, o));
  if (measure) await pass((x) => fit(topic, x, o));
  if (review) {
    // any change, words included: a review that only rewords ("two jobs" → "six jobs") can still state a wrong number
    const before = contentOf(sb);
    await pass((x) => firstViewer(topic, x, o));
    if (facts && contentOf(sb) !== before) await pass((x) => check(topic, x, o));
    if (measure) await pass((x) => fit(topic, x, o));
  }
  return { ...sb, topic };
}

/** With narration a short can't be squeezed, so if it runs long, the planner cuts words (twice at most). */
export async function fit(topic, sb, { model, tries = 3, measure, facts, save = () => {} }) {
  const { base } = setup(topic);
  let trimmed = false;
  for (let round = 1; round <= 2; round++) {
    const m = await measure(sb);
    log(`narrated, it runs ${m.seconds.toFixed(1)} s`);
    if (!m.over) break;
    const words = Math.ceil(m.over * 2.6 * pace()) + 4; // over is in played seconds; words are spoken at timeline rate
    const ask = `${base}\n\n## Your storyboard\n\n${JSON.stringify(sb)}\n\n## It's too long\n\nNarrated, it runs ${m.seconds.toFixed(1)} s; a Short must end by 59 s. Cut about ${words} spoken words (or a step) where it loses least: repeated ideas, filler, a step that adds nothing new. Keep every "ask", the facts and the stages' numbers. Return the whole storyboard.`;
    const retry = (bad, errs) => `${ask}\n\n## Your shorter storyboard\n\n${JSON.stringify(bad)}\n\n## It has these problems: fix them and return the whole storyboard\n\n${errs.map((e) => `- ${e}`).join("\n")}`;
    sb = await settle(ask, retry, { model, tries, what: `trimming ${m.over.toFixed(1)} s`, strict: false });
    save(sb);
    trimmed = true;
  }
  if (!trimmed) return sb;
  // Trimming rewrote lines after the fact check, so check the final words once more (it may reword them).
  if (facts) {
    sb = await check(topic, sb, { model, tries, facts });
    save(sb);
  }
  const m = await measure(sb);
  if (m.over) throw new Error(`the narrated short still runs ${m.seconds.toFixed(1)} s${facts ? " after the last fact check" : ""}; cut about ${Math.ceil(m.over * 2.6 * pace()) + 2} spoken words or a step, then run --check`);
  log(`narrated, it runs ${m.seconds.toFixed(1)} s`);
  return sb;
}

const REVIEWED = {
  type: "object",
  additionalProperties: false,
  required: ["notes", "storyboard"],
  properties: { notes: { type: "array", items: { type: "string" } }, storyboard: SCHEMA },
};

/** The planner watches a still of every step with what's said over it, as a first-time viewer, and fixes what confuses. */
export async function firstViewer(topic, sb, { model, tries = 3, review }) {
  const { base } = setup(topic);
  const brand = readJSON(path.join(ROOT, "brand.json"));
  const { dir, frames } = await review(sb);
  const list = frames.map((f, k) => `${k + 1}. ${f.file}\n   scene ${f.scene + 1}${f.step ? `, step ${f.step}` : ""}${f.ask ? " (a question to the viewer; the answer hasn't played yet)" : ""}${f.said ? `: the narrator says "${f.said}"` : ""}`).join("\n");
  const ask = `${base}

## Your storyboard

${JSON.stringify(sb)}

## Now watch it as a first-time viewer

You are one of the audience (${brand.audience}), seeing this topic for the first time, on a phone, once. ${PLANNER.cli === "codex" ? "The images are attached in this order; look at each" : "Read each image below in order with the Read tool"}: it is the frame at the end of that scene or step, and the line is what the narrator says over it.

${list}

Note every moment that would lose you:
- a term or name used before it's explained, or never explained;
- words describing something the picture doesn't show (or the picture showing something nobody explains);
- a jump in reasoning: the "why" is missing before the "what";
- an answer shown before you've been asked to guess, or a question that's too vague to guess;
- too much at once in one step, or text too small or crowded to read;
- a number or claim that doesn't match what's on screen.

Then return the storyboard with those moments fixed, changing as little as you can: keep what works word for word. Keep it under the same length (cut a word for every word you add). In "notes", list each problem you found and what you changed, in one line each; if nothing confused you, say so and return the storyboard unchanged.`;
  let notes = [];
  const retry = (bad, errs) => `${ask}\n\n## Your corrected storyboard\n\n${JSON.stringify(bad)}\n\n## It has these problems: fix them and return notes and the whole storyboard\n\n${errs.map((e) => `- ${e}`).join("\n")}`;
  const out = await settle(ask, retry, { model, tries, what: "watching the stills as a first-time viewer", schema: REVIEWED, dir, images: PLANNER.cli === "codex" ? frames.map((f) => f.file) : [], strict: false,
    unwrap: (r) => { notes = Array.isArray(r?.notes) ? r.notes : []; return r?.storyboard; } });
  notes.forEach((n) => log(`  viewer: ${n}`));
  const before = lines(sb), after = lines(out);
  [...after].filter(([k, v]) => before.get(k) !== v).forEach(([k, v]) => log(`  ${where(k)}: "${before.get(k) ?? ""}" → "${v}"`));
  return out;
}

/** Have the planner check a storyboard's lines against what its stages compute, and correct them. */
export async function check(topic, sb, { model, tries = 3, facts }) {
  const { base } = setup(topic);
  // Words only should change; if the stages changed too, their numbers did, so check once more.
  for (let round = 1; round <= 2; round++) {
    const found = await facts(sb);
    if (!found.length) break;
    const ask = factBrief(base, sb, found);
    const retry = (bad, errs) => `${ask}\n\n## Your corrected storyboard\n\n${JSON.stringify(bad)}\n\n## It has these problems: fix them and return the whole storyboard\n\n${errs.map((e) => `- ${e}`).join("\n")}`;
    const checked = await settle(ask, retry, { model, tries, what: "checking every line against what the stages compute", strict: false });
    const before = lines(sb), after = lines(checked);
    const changed = [...after].filter(([k, v]) => before.get(k) !== v);
    changed.forEach(([k, v]) => log(`  ${where(k)}: "${before.get(k) ?? ""}" → "${v}"`));
    if (!changed.length) log("  every line already matched");
    const same = stageOnly(checked) === stageOnly(sb);
    sb = checked;
    if (same) break;
    log(round === 1 ? "the stages changed too, so checking once more" : "the stages changed again; check the numbers in the stills");
  }
  return { ...sb, topic };
}
