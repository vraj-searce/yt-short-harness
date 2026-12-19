// make-short: topic (or a storyboard file) in, a checked YouTube Short out.
import fs from "fs";
import path from "path";
import { ROOT, SHORTS, slugify, need, log, run, readJSON, writeJSON } from "./lib.mjs";
import { validate, styleNotes, schedule, usePace, paced } from "./storyboard.mjs";
import { plan, check, fit, firstViewer, usePlanner, plannerName, contentOf } from "./plan.mjs";
import { prepareMedia, assetUrl } from "./media.mjs";
import { render, stills, facts } from "./render.mjs";
import { speak, lines as spokenLines, hasNarration, elevenKey } from "./voice.mjs";
import { srt } from "./captions.mjs";
import { qa, sheet } from "./qa.mjs";
import { hear } from "./hear.mjs";
import { renderHyperframes } from "./hyperframes.mjs";
import { caller, defaultModel } from "./caller.mjs";
import { resolveModel, modelChoices } from "./models.mjs";

const HELP = `make-short: topic in, YouTube Short out   (AI agents: read AGENTS.md first)

  ./make-short "Consistent hashing"                 plan with Codex or Claude, narrate, render, check
  ./make-short "Rate limiting" --plan-only          just write the storyboard (edit it, then render it)
  ./make-short --storyboard shorts/rate-limiting/storyboard.json   render a storyboard you edited
  ./make-short --storyboard examples/caching.storyboard.json --stills   frames only, to check layout fast
  ./make-short --storyboard shorts/rate-limiting/storyboard.json --check    check its lines against the numbers
  ./make-short --storyboard shorts/rate-limiting/storyboard.json --review   watch it as a first-time viewer, fix confusions
  ./make-short "Rate limiting" --model opus-5.5     plan with this model (gpt-6.2-astra runs on Codex)

Options:
  --storyboard <file>   render this storyboard instead of planning one
  --plan-only           stop after writing the storyboard
  --check               with --storyboard: check every line against what the stages compute (and the length), and correct it
  --review              with --storyboard: the planner watches a still of every step as a first-time viewer and fixes what confuses
  --no-review           when planning: skip the first-time-viewer pass (faster)
  --stills              render frames (each scene, each question and each step) instead of the video
  --silent              no sound track (captions still follow the narration's timing)
  --draft               30 fps, fast encode (for checking the motion)
  --fps <n>             frames per second (default 60)
  --scale 2             2160×3840 instead of 1080×1920
  --model <name>        the model that writes and checks the storyboard; its name picks Claude or Codex:
                        opus-5.5, sonnet, claude-opus-5-5, gpt-6.2-astra… (--models lists them)
                        default: the Claude Code or Codex chat that ran this, on its model;
                        from a terminal, brand.json "planner"
  --planner <cli>       codex or claude, on that CLI's default model (unless --model or the chat says otherwise)
  --models              list the models --model takes
  --which-planner       say who would plan, on which model, and stop
  --pace <x>            play the finished short x times faster, sound and all, pitch kept (default: brand.json "pace")
  --engine <name>       html (the harness's own engine, default) or hyperframes (graphics-heavy, rendered by
                        HyperFrames into shorts/<slug>-hf/), or both, for an A/B pair from one storyboard
  --name <slug>         output folder name under shorts/
  --free                use no paid voice service: ignore the ElevenLabs key, so Edge TTS narrates (brand.json
                        narrator.fallback) and Whisper does the listening check
`;

const FLAGS = ["--plan-only", "--stills", "--draft", "--check", "--review", "--no-review", "--silent", "--which-planner", "--models", "--free"];
const VALUED = ["--storyboard", "--model", "--planner", "--fps", "--scale", "--name", "--pace", "--engine"];
function args(argv) {
  const o = { _: [] };
  const fail = (msg) => { console.error(`${msg} (see --help)`); process.exit(1); };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i], v;
    if (a.startsWith("--") && a.includes("=")) [a, v] = [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)];
    const key = a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (a === "-h" || a === "--help") o.help = true;
    else if (FLAGS.includes(a)) o[key] = true;
    else if (VALUED.includes(a)) {
      if (v === undefined) v = argv[++i];
      if (!v || v.startsWith("--")) fail(`${a} needs a value`);
      o[key] = v;
    } else if (a.startsWith("--")) fail(`unknown option ${a}`);
    else o._.push(a);
  }
  return o;
}

const o = args(process.argv.slice(2));
if (o.free) process.env.SHORTS_FREE = "1"; else delete process.env.SHORTS_FREE; // read by elevenKey(); the planner never gets the key anyway
if (o.models) {
  console.log(modelChoices());
  process.exit(0);
}
if (o.help || (!o._.length && !o.storyboard && !o.whichPlanner)) {
  console.log(HELP);
  process.exit(o.help ? 0 : 1);
}
need("ffmpeg");

const brand = readJSON(path.join(ROOT, "brand.json"));
// Who plans: --model (its name says Claude or Codex), else --planner, else the Claude Code or Codex chat that ran
// this (on the model that chat is on now), else brand.json. brand.json's "model" belongs to the CLI it names; its
// "effort" is Codex's reasoning effort.
const plannerConf = typeof brand.planner === "string" ? { cli: brand.planner } : { ...(brand.planner || {}) };
const brandCli = plannerConf.cli || "claude";
let picked = null;
try {
  if (o.model) picked = resolveModel(o.model);
  if (picked && o.planner && o.planner !== picked.cli)
    throw new Error(`${picked.model} runs on ${picked.cli === "codex" ? "Codex" : "Claude"}, not ${o.planner}: drop --planner, or choose one of its models.`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const from = caller();
const plannerCli = picked?.cli || o.planner || from?.cli || brandCli;
const conf = { cli: plannerCli };
if (plannerCli === "codex" && plannerConf.effort) conf.effort = plannerConf.effort;
if (plannerCli === brandCli && plannerConf.model) Object.assign(conf, { model: plannerConf.model, source: "brand.json" });
if (from?.cli === plannerCli && from.model)
  Object.assign(conf, { model: from.model, source: `this ${plannerCli === "codex" ? "Codex" : "Claude Code"} session's` });
if (picked) Object.assign(conf, { model: picked.model, source: "--model" });
try {
  usePlanner(conf);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const plannerLine = `${plannerName()}, ${conf.model ? `${conf.model} (${conf.source})` : defaultModel(plannerCli)}${conf.effort ? `, effort ${conf.effort}` : ""}`;
if (process.env.CODEX_SANDBOX)
  console.error(`Codex is running this inside its sandbox${process.env.CODEX_SANDBOX_NETWORK_DISABLED ? ", with the network off" : ""}. The harness needs the network (the planner, ElevenLabs) and sandboxes of its own (codex exec, the browser), so it will likely fail here: let Codex run it outside the sandbox (approve its request to, or use Full access).`);
if (o.whichPlanner) {
  console.log(`planner: ${plannerLine}`);
  process.exit(0);
}
if (o._.length || o.check || o.review) log(`planner: ${plannerLine}`); // only runs that ask the planner
if (o.engine && !["html", "hyperframes", "both"].includes(o.engine)) {
  console.error(`--engine is html, hyperframes or both (got ${o.engine})`);
  process.exit(1);
}
try {
  usePace(o.pace ?? brand.pace ?? 1);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const narrator = { ...(brand.narrator || {}), hosts: [brand.url] };
const narrate = narrator.on !== false;
const sound = brand.sound || {};

/** A storyboard timed to its narration (synthesized here, cached by line). */
async function timed(sb, { voice: withVoice = true } = {}) {
  const voice = withVoice && narrate && hasNarration(sb) ? await speak(spokenLines(sb), narrator) : null;
  return { story: schedule(sb, voice), voice };
}
/** …with its theme and media too: what the engine renders. */
async function toStory(sb, opts) {
  const { story, voice } = await timed(sb, opts);
  story.theme = { ...brand, ...(sb.theme || {}) };
  story.assets = { [story.theme.logo]: assetUrl(story.theme.logo) };
  story.media = await prepareMedia(story);
  return { story, voice };
}

/** The moments worth a look: each scene's end; in visual scenes the intro, each question (before its answer) and each step's end. */
function moments(story) {
  const out = [];
  story.scenes.forEach((s, i) => {
    const at = (x) => +(s.start + x).toFixed(2);
    if (s.type === "visual" && s.steps?.length) {
      if (s.say) out.push({ t: at(s.steps[0].start - 0.1), scene: i, step: 0, said: s.say });
      s.steps.forEach((st, k) => {
        if (st.ask) out.push({ t: at(st.act - 0.1), scene: i, step: k + 1, said: st.ask, ask: true });
        out.push({ t: at(Math.min(st.end, s.duration - 0.4) - 0.15), scene: i, step: k + 1, said: st.say || "" });
      });
    } else out.push({ t: at(Math.max(0.8, s.duration - 0.7)), scene: i, step: 0, said: s.say || "" });
  });
  return out;
}

// Hooks for planning: what the stages compute, how long it runs narrated, and stills to watch it by.
const replay = async (sb) => facts((await toStory(sb, { voice: false })).story);
const measure = async (sb) => {
  const { story } = await timed(sb);
  return { seconds: story.seconds, over: story.over || 0 };
};
const review = async (sb) => {
  const { story } = await toStory(sb);
  const dir = path.join(SHORTS, ".cache", "review");
  fs.rmSync(dir, { recursive: true, force: true });
  const ms = moments(story);
  const { files } = await stills(story, ms.map((m) => m.t), dir);
  const frames = [];
  for (const [k, f] of files.entries()) {
    // smaller copies: plenty to read, cheaper to look at
    const jpg = path.join(dir, `${String(k + 1).padStart(2, "0")}.jpg`);
    await run("ffmpeg", ["-y", "-loglevel", "error", "-i", f, "-vf", "scale=720:-2", "-q:v", "3", jpg]);
    fs.unlinkSync(f);
    frames.push({ ...ms[k], file: jpg });
  }
  return { dir, frames };
};
const hooks = { model: picked?.model, facts: replay, measure: narrate ? measure : null };

const topic = o._.join(" ").trim();
// Where the storyboard goes: --name, else the folder of a storyboard.json under shorts/, else the topic's slug.
const inShorts = o.storyboard && path.basename(o.storyboard) === "storyboard.json" && path.dirname(path.resolve(o.storyboard)).startsWith(SHORTS + path.sep);
const slugOf = (x) => o.name || (inShorts ? path.basename(path.dirname(path.resolve(o.storyboard))) : slugify(x.topic || topic || x.title || path.basename(o.storyboard || "short", ".json")));
const saveTo = (x) => { const d = path.join(SHORTS, slugOf(x)); fs.mkdirSync(d, { recursive: true }); writeJSON(path.join(d, "storyboard.json"), x); };
/** A planning pass failed: say what, and where the last storyboard that passed is. */
const failed = (e, x) => {
  console.error(`\n${e.message}`);
  if (x) console.error(`The last storyboard that passed is ${path.relative(ROOT, path.join(SHORTS, slugOf(x), "storyboard.json"))}: edit it, then render it with --storyboard (or try --check again).`);
  process.exit(1);
};
let sb;
let last = null; // the latest storyboard that passed, saved as it goes
const save = (x) => { last = x; saveTo(x); };
if (o.storyboard) {
  sb = readJSON(o.storyboard);
  if (o.check || o.review) {
    const errs = validate(sb);
    if (errs.length) {
      console.error("Fix these first:\n" + errs.map((e) => `  - ${e}`).join("\n"));
      process.exit(1);
    }
    const about = sb.topic || topic || sb.title || "";
    const h = { ...hooks, save: (x) => save({ ...x, topic: about }) };
    try {
      if (o.check) h.save(sb = await check(about, sb, h));
      if (o.review) {
        const before = contentOf(sb);
        h.save(sb = await firstViewer(about, sb, { ...h, review }));
        if (contentOf(sb) !== before) h.save(sb = await check(about, sb, h));
      }
      if (hooks.measure && hasNarration(sb)) h.save(sb = await fit(about, sb, h));
    } catch (e) {
      failed(e, last);
    }
    sb = { ...sb, topic: about };
  }
} else {
  try {
    sb = await plan(topic, { ...hooks, review: o.noReview ? null : review, save });
  } catch (e) {
    failed(e, last);
  }
}
// Validate before saving: an imported storyboard that doesn't pass must not replace the last good one.
const errs = validate(sb);
if (errs.length) {
  console.error(`The storyboard has problems${o.storyboard ? " (nothing was saved)" : ""}:\n` + errs.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}
const slug = slugOf(sb);
const dir = path.join(SHORTS, slug);
fs.mkdirSync(dir, { recursive: true });
if (o.check || o.review || !o.storyboard || path.resolve(o.storyboard) !== path.join(dir, "storyboard.json")) writeJSON(path.join(dir, "storyboard.json"), sb);
log(`storyboard: ${path.relative(ROOT, path.join(dir, "storyboard.json"))}`);
if (o.planOnly || o.check || o.review) process.exit(0);
const notes = styleNotes(sb, { narration: hasNarration(sb) });
if (notes.length) log("hints (it still renders):\n" + notes.map((e) => `  - ${e}`).join("\n"));

const { story, voice } = await toStory(sb);
log(`${story.scenes.length} scenes, ${story.seconds.toFixed(1)} s${story.pace !== 1 ? ` (timeline ${story.duration.toFixed(1)} s at pace ${story.pace})` : ""}${story.narrated ? " narrated" : ""}: ${story.scenes.map((s) => `${s.type} ${(s.duration / story.pace).toFixed(1)}s`).join(" · ")}`);
if (story.over && !o.stills) {
  console.error(`Narrated, the short runs ${story.seconds.toFixed(1)} s; a Short must end by 59 s. Cut about ${Math.ceil(story.over * 2.6 * story.pace) + 2} spoken words ("say"/"ask") or a step in ${path.relative(ROOT, path.join(dir, "storyboard.json"))}, or run it with --check to have ${plannerName()} trim it.`);
  process.exit(1);
}

if (o.stills) {
  const ms = moments(story);
  const { files, issues } = await stills(story, ms.map((m) => m.t), path.join(dir, "stills"), { scale: Number(o.scale || 1) });
  if (issues.length) console.log("layout:\n" + issues.map((e) => `  - ${e}`).join("\n"));
  if (files.length > 1) await sheet(files, path.join(dir, "stills", "sheet.jpg"));
  log(`stills: ${path.relative(ROOT, path.join(dir, "stills"))} (${files.length}, plus sheet.jpg)`);
  process.exit(0);
}

const fps = Number(o.fps || (o.draft ? 30 : 60));
const scale = Number(o.scale || 1);
const engine = o.engine || "html";
if (scale > 1 && engine !== "html") log("--scale applies to the html engine only; HyperFrames renders 1080×1920");

/** Captions, upload text, the checks and the listening check for one finished file; prints the result. */
async function finish(mp4, outDir, outSlug, issues, timings = {}) {
  fs.writeFileSync(path.join(outDir, `${outSlug}.srt`), srt(paced(story)));
  fs.writeFileSync(path.join(outDir, "upload.txt"), `${sb.title || topic}\n\n${sb.description || ""}\n\n${(sb.hashtags || []).join(" ")}\n`);
  const report = { ...(await qa(mp4, paced(story), issues, outDir)), engine: timings.engine, renderSeconds: timings.seconds, pace: story.pace };
  if (narrate && voice && narrator.hear !== false) {
    // nobody listens before upload, so a transcriber does: every scripted word should come back
    log(`listening to it: transcribing the soundtrack (${elevenKey() ? "ElevenLabs Scribe" : "Whisper on this Mac"}) to check every word comes through…`);
    const h = await hear(mp4, spokenLines(sb)).catch((e) => ({ error: e.message }));
    if (h) {
      report.heard = h;
      if (h.error) report.warnings.push(`couldn't transcribe the sound to check it (${h.error})`);
      else if (h.missing.length) report.warnings.push(`words the transcriber didn't hear: ${h.missing.join(", ")} (listen around them; a respelling in brand.json narrator.pronounce can fix a name)`);
    }
  }
  writeJSON(path.join(outDir, "report.json"), report);
  console.log(`\n✓ ${path.relative(ROOT, mp4)}  ${report.width}×${report.height}, ${report.duration.toFixed(1)} s, ${report.fps} fps${report.audio ? `, sound ${report.audio.lufs} LUFS` : ", no sound"}`);
  console.log(`  captions: ${outSlug}.srt · title/description: upload.txt · contact sheet: contact-sheet.jpg`);
  console.log(report.warnings.length ? "  check:\n" + report.warnings.map((w) => `   - ${w}`).join("\n") : `  checks passed: no layout problems, no sudden jumps, sound levels right${report.heard?.missing ? ", every word heard" : ""}`);
  if (report.heard === undefined && narrate && voice && narrator.hear !== false) console.log("  (the listening check didn't run: no ElevenLabs key and no Whisper)");
}

if (engine === "html" || engine === "both") {
  const mp4 = path.join(dir, `${slug}${scale > 1 ? "-4k" : ""}.mp4`);
  log(`rendering ${scale > 1 ? "2160×3840" : "1080×1920"} at ${fps} fps…`);
  const t0 = Date.now();
  const { issues } = await render(story, mp4, { fps, scale, draft: o.draft, voice, sound, silent: o.silent });
  await finish(mp4, dir, slug, issues, { engine: "html", seconds: Math.round((Date.now() - t0) / 1000) });
}
if (engine === "hyperframes" || engine === "both") {
  // its own folder beside the html one, so an A/B pair from one storyboard sits side by side
  const hfSlug = `${slug}-hf`, hfDir = path.join(SHORTS, hfSlug);
  fs.mkdirSync(hfDir, { recursive: true });
  writeJSON(path.join(hfDir, "storyboard.json"), sb);
  const t0 = Date.now();
  const { mp4, issues } = await renderHyperframes({ sb, story, voice, brand, sound, dir: hfDir, slug: hfSlug, model: picked?.model, fps, silent: o.silent });
  await finish(mp4, hfDir, hfSlug, issues, { engine: "hyperframes", seconds: Math.round((Date.now() - t0) / 1000) });
}
