// The HyperFrames engine: the same storyboard, narration and timing as the harness's own engine, drawn as a
// graphics-first HyperFrames composition (HTML + GSAP) that the planner writes, checked with `hyperframes check`,
// rendered by `hyperframes render`, then given the harness's own sound track and checks.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import vm from "vm";
import { ROOT, ASSETS, ENGINE, run, log } from "./lib.mjs";
import { paced } from "./storyboard.mjs";
import { askPlanner, plannerName } from "./plan.mjs";
import { soundtrack } from "./audio.mjs";

const HF = path.join(ROOT, "node_modules", ".bin", "hyperframes");
const GSAP = path.join(ROOT, "node_modules", "gsap", "dist", "gsap.min.js");
const KINDS = ["tick", "flip", "pop", "sweep", "rise", "swoosh", "thud", "buzz", "chime", "pen", "snip", "warn", "down", "ask"];

export const hyperframesReady = () => fs.existsSync(HF) && fs.existsSync(GSAP);

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["css", "markup", "script", "cues"],
  properties: {
    css: { type: "string" },
    markup: { type: "string" },
    script: { type: "string" },
    cues: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["t", "kind"], properties: { t: { type: "number" }, kind: { type: "string", enum: KINDS } } },
    },
  },
};

const r2 = (x) => Math.round(x * 100) / 100;

// engine.css's palette as hex: GSAP tweens colours between hex values, not oklch() or var()
export const PALETTE = {
  bg: "#0c0d10", "bg-deep": "#050608", ink: "#f3f3f6", "ink-2": "#cfd0d6", "ink-3": "#afb0b9", "ink-4": "#73747c",
  accent: "#aa95fc", "accent-text": "#c8bcff", pen: "#fd765d", good: "#67d283",
  g0: "#44d6d6", g1: "#f1c45e", g2: "#f084c4", g3: "#70b7fa", g4: "#7bd77f", g5: "#c295e3",
};

/** What the planner needs to time the picture: scenes, steps and spoken lines in film seconds (paced). */
function timing(ps) {
  const lineOf = (v, base, text) => (v ? { text, at: r2(base + v.at), end: r2(base + v.at + v.dur) } : undefined);
  return ps.scenes.map((s, i) => {
    const base = s.start;
    const out = { scene: i, type: s.type, start: r2(s.start), duration: r2(s.duration) };
    if (s.say) out.line = lineOf(s.voice, base, s.say);
    if (s.type === "visual") {
      out.steps = (s.steps || []).map((st, k) => ({
        step: k, start: r2(base + st.start), act: r2(base + (st.act ?? st.start)), end: r2(base + st.end),
        ...(st.ask ? { question: lineOf(st.askVoice, base, st.ask) } : {}),
        ...(st.say ? { line: lineOf(st.voice, base, st.say) } : {}),
      }));
    }
    return out;
  });
}

// ── the brand frame (brand/frame.css, brand/TEMPLATE.md): drawn by the harness, the same as the html engine's ──
// Background, brand chip, each scene's label and headline, the captions and the step dots. The planner draws
// only the picture, inside PICTURE (or CTA_PICTURE on the closing card).
export const PICTURE = { x0: 60, x1: 1020, y0: 540, y1: 1220 };
export const CTA_PICTURE = { x0: 60, x1: 1020, y0: 280, y1: 640 };
const CAP_TOP = 1252, DOTS_TOP = 1394, COPY_TOP = 290;

/** The engine's caption phrases (engine.js phrases()): clauses, long ones split evenly, short ones joined. */
function phrases(words) {
  const clauses = [];
  let cur = [];
  for (const w of words) { cur.push(w); if (/[.?!,;:]$/.test(w.text)) { clauses.push(cur); cur = []; } }
  if (cur.length) clauses.push(cur);
  const chars = (ws) => ws.map((x) => x.text).join(" ").length;
  const out = [];
  for (const c of clauses) {
    const prev = out[out.length - 1];
    if (prev && (c.length <= 2 || prev.length <= 2) && prev.length + c.length <= 6 && chars(prev) + chars(c) <= 30) { prev.push(...c); continue; }
    const parts = Math.max(Math.ceil(c.length / 5), Math.ceil(chars(c) / 32));
    for (let k = 0; k < parts; k++) {
      const a = Math.round((k * c.length) / parts), b = Math.round(((k + 1) * c.length) / parts);
      if (b > a) out.push(c.slice(a, b));
    }
  }
  return out;
}

/** Caption groups in film seconds: phrases of each spoken line; a question shows whole until its answer starts. */
function captionGroups(ps) {
  const groups = [];
  const add = (v, base, { whole = false, until = null } = {}) => {
    if (!v?.words?.length) return;
    const ws = v.words.map((w) => ({ text: w.text, start: base + v.at + w.start, end: base + v.at + w.end }));
    const parts = whole ? [ws] : phrases(ws);
    parts.forEach((g, k) => groups.push({ words: g, natural: k + 1 < parts.length ? parts[k + 1][0].start : whole && until !== null ? until : base + v.at + v.dur + 0.45 }));
  };
  ps.scenes.forEach((s) => {
    if (s.type !== "visual") return; // as in the html engine: only visual scenes are captioned (the hook and cta show their words)
    add(s.voice, s.start);
    for (const st of s.steps || []) { add(st.askVoice, s.start, { whole: true, until: s.start + (st.act ?? st.start) }); add(st.voice, s.start); }
  });
  groups.sort((a, b) => a.words[0].start - b.words[0].start);
  return groups.map((g, i) => {
    const open = Math.max(0, g.words[0].start - 0.04);
    const next = groups[i + 1] ? groups[i + 1].words[0].start - 0.04 : Infinity;
    return { words: g.words, open: r2(open), close: r2(Math.min(next, g.natural, ps.duration)) };
  });
}

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Headline text as word spans: *words* in the accent text colour, _words_ as plain words (no drawn underline here). */
function headlineWords(text, id) {
  let k = 0;
  return String(text || "").split(/(\*[^*]+\*|_[^_]+_)/).filter(Boolean).map((part) => {
    const em = part.startsWith("*");
    const inner = em || part.startsWith("_") ? part.slice(1, -1) : part;
    return inner.split(/(\s+)/).map((w) => (/^\s+$/.test(w) || !w ? (w ? " " : "") : `<span class="hw${em ? " em" : ""}" id="${id}-w${k++}">${esc(w)}</span>`)).join("");
  }).join("");
}

function frame(ps, brand) {
  const logoFile = path.join(ASSETS, brand.logo || "logo.svg");
  const logo = /\.svg$/i.test(logoFile)
    ? fs.readFileSync(logoFile, "utf8").replace(/<\?xml[^>]*>/, "").trim()
    : `<img alt="" style="object-fit:contain" src="data:image/${path.extname(logoFile).slice(1).toLowerCase().replace("jpg", "jpeg")};base64,${fs.readFileSync(logoFile).toString("base64")}">`;
  const markup = [], script = [];
  const last = ps.scenes.length - 1;
  const T = (x) => r2(x);
  // background drift, as engine.js renderAt(): the glow on two slow sines, the dot grid sliding diagonally
  for (let t = 0; t < ps.duration; t += 0.5) {
    const at = (u) => ({ x: r2(Math.sin(u * 0.33) * 140), y: r2(Math.cos(u * 0.27) * 220 - 120) });
    const a = at(t), b = at(Math.min(ps.duration, t + 0.5));
    script.push(`tl.fromTo("#bg-glow", { x: ${a.x}, y: ${a.y} }, { x: ${b.x}, y: ${b.y}, duration: ${T(Math.min(0.5, ps.duration - t))}, ease: "none", immediateRender: ${t === 0} }, ${T(t)});`);
  }
  for (let k = 0, t = 0; t < ps.duration; k++, t += 4.25) {
    const y0 = (k % 2) * 17;
    const d = Math.min(4.25, ps.duration - t), f = d / 4.25; // the last one stops with the film
    script.push(`tl.fromTo("#bg-grid", { x: 0, y: ${y0} }, { x: ${r2(34 * f)}, y: ${r2(y0 + 17 * f)}, duration: ${r2(d)}, ease: "none", immediateRender: ${k === 0} }, ${T(t)});`);
  }
  // the brand chip: on every scene but the first and the closing card
  const chipOn = (k) => k > 0 && ps.scenes[k].type !== "cta" && ps.scenes[k].type !== "hook";
  script.push(`tl.set("#brand-chip", { autoAlpha: 0 }, 0);`);
  ps.scenes.forEach((sc, k) => {
    if (chipOn(k) && !(k > 0 && chipOn(k - 1))) script.push(`tl.fromTo("#brand-chip", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: "power4.out", immediateRender: false }, ${T(sc.start)});`);
    if (chipOn(k) && k < last && !chipOn(k + 1)) script.push(`tl.fromTo("#brand-chip", { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.3, ease: "power2.in", immediateRender: false }, ${T(sc.start + sc.duration - 0.32)});`);
  });
  // each scene's label and headline (or the closing card's brand, line and URL)
  ps.scenes.forEach((sc, k) => {
    const id = `h${k}`, end = sc.start + sc.duration;
    const out = k < last ? `tl.fromTo("#${id} .copy", { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: -30, duration: 0.3, ease: "power2.in", immediateRender: false }, ${T(end - 0.32)});` : "";
    if (sc.type === "cta") {
      markup.push(`<div id="${id}" class="clip hdr" data-start="${T(sc.start)}" data-duration="${T(sc.duration)}"><div class="copy cta-copy"><div class="brand-big" id="${id}-brand"><span class="logo-big">${logo}</span><span>${esc(brand.name)}</span></div><div class="display lg" id="${id}-head">${headlineWords(sc.headline, id)}</div><div class="cta-url-wrap"><div class="cta-url" id="${id}-url">${esc(sc.url || brand.url)}</div></div>${sc.sub ? `<div class="body cta-sub" id="${id}-sub">${esc(sc.sub)}</div>` : ""}</div></div>`);
      script.push(`tl.fromTo("#${id}-brand", { autoAlpha: 0, y: 22, scale: 0.94 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.9, ease: "power4.out" }, ${T(sc.start + 0.1)});`);
      script.push(`tl.fromTo("#${id}-head .hw", { autoAlpha: 0, y: 46 }, { autoAlpha: 1, y: 0, duration: 0.9, ease: "expo.out", stagger: 0.065 }, ${T(sc.start + 0.4)});`);
      script.push(`tl.fromTo("#${id}-url", { autoAlpha: 0, y: 18, scale: 0.9 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.9, ease: "power4.out" }, ${T(sc.start + 1.0)});`);
      if (sc.sub) script.push(`tl.fromTo("#${id}-sub", { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.8, ease: "power4.out" }, ${T(sc.start + 1.4)});`);
      return;
    }
    const head = sc.headline || (sc.type === "hook" ? sc.text : "");
    if (!head && !sc.label) return;
    markup.push(`<div id="${id}" class="clip hdr" data-start="${T(sc.start)}" data-duration="${T(sc.duration)}"><div class="copy" style="top: ${COPY_TOP}px">${sc.label ? `<div class="label" id="${id}-label"><span class="label-text">${esc(sc.label)}</span></div>` : ""}${head ? `<div class="display md${sc.label ? " after-label" : ""}" id="${id}-head">${headlineWords(head, id)}</div>` : ""}</div></div>`);
    if (k > 0 && sc.label) script.push(`tl.fromTo("#${id}-label", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.7, ease: "power4.out" }, ${T(sc.start + 0.05)});`);
    if (k > 0 && head) script.push(`tl.fromTo("#${id}-head .hw", { autoAlpha: 0, y: 36 }, { autoAlpha: 1, y: 0, duration: 0.8, ease: "expo.out", stagger: 0.055 }, ${T(sc.start + 0.15)});`);
    if (out) script.push(out);
  });
  // captions: the phrase being said, its spoken words full, the word being said in the accent
  captionGroups(ps).forEach((g, i) => {
    markup.push(`<div id="cap${i}" class="clip cap" data-start="${g.open}" data-duration="${r2(Math.max(0.05, g.close - g.open))}" data-layout-allow-caption-zone><div class="subs" style="top: ${CAP_TOP}px">${g.words.map((w, k) => `<span class="sw" id="cap${i}-w${k}">${esc(w.text)}</span>`).join(" ")}</div></div>`);
    script.push(`tl.fromTo("#cap${i} .subs", { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.18, ease: "power4.out" }, ${g.open});`);
    g.words.forEach((w, k) => {
      script.push(`tl.fromTo("#cap${i}-w${k}", { opacity: 0.42, color: "${PALETTE.ink}" }, { opacity: 1, color: "${PALETTE["accent-text"]}", duration: 0.05, immediateRender: false }, ${r2(w.start)});`);
      script.push(`tl.fromTo("#cap${i}-w${k}", { color: "${PALETTE["accent-text"]}" }, { color: "${PALETTE.ink}", duration: 0.05, immediateRender: false }, ${r2(Math.max(w.start + 0.05, w.end))});`);
    });
  });
  // step dots under the caption, for visual scenes with more than one step
  ps.scenes.forEach((sc, k) => {
    const steps = sc.type === "visual" ? sc.steps || [] : [];
    if (steps.length < 2) return;
    const id = `d${k}`;
    markup.push(`<div id="${id}" class="clip dots" data-start="${T(sc.start)}" data-duration="${T(sc.duration)}"><div class="vis-dots" style="top: ${DOTS_TOP}px">${steps.map((_, j) => `<span id="${id}-${j}"></span>`).join("")}</div></div>`);
    script.push(`tl.fromTo("#${id} .vis-dots", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, ease: "power4.out" }, ${T(sc.start + steps[0].start)});`);
    steps.forEach((st, j) => {
      script.push(`tl.fromTo("#${id}-${j}", { backgroundColor: "${PALETTE["ink-4"]}", opacity: 0.4, scale: 1 }, { backgroundColor: "${PALETTE.accent}", opacity: 1, scale: 1.25, duration: 0.2, immediateRender: ${j === 0} }, ${T(sc.start + st.start)});`);
      if (j < steps.length - 1) script.push(`tl.fromTo("#${id}-${j}", { backgroundColor: "${PALETTE.accent}", scale: 1.25 }, { backgroundColor: "${PALETTE["ink-4"]}", scale: 1, duration: 0.2, immediateRender: false }, ${T(sc.start + st.end)});`);
    });
  });
  return {
    before: `<div class="bg"><div class="bg-glow" id="bg-glow"></div><div class="bg-grid" id="bg-grid"></div><div class="bg-vignette"></div></div>`,
    after: `${markup.join("\n")}\n<div class="brand-chip" id="brand-chip"><span class="logo-chip">${logo}</span><span>${esc(brand.name)}</span></div>`,
    script: script.join("\n"),
  };
}

/** The engine's line icons as an SVG sprite: <svg class="ic"><use href="#i-server"/></svg>. */
function iconSprite() {
  const src = fs.readFileSync(path.join(ENGINE, "icons.js"), "utf8");
  const icons = vm.runInNewContext(`${src}\n;ICONS`, {});
  const symbols = Object.entries(icons).map(([name, d]) => `<symbol id="i-${name}" viewBox="0 0 64 64"><path d="${d}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></symbol>`);
  return { names: Object.keys(icons), svg: `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${symbols.join("")}</svg>` };
}

function themeCss() {
  return `${fs.readFileSync(path.join(ASSETS, "fonts", "fonts.css"), "utf8")}
${fs.readFileSync(path.join(ROOT, "brand", "frame.css"), "utf8")}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1080px; height: 1920px; overflow: hidden; background: var(--bg); }
#root { position: relative; width: 1080px; height: 1920px; overflow: hidden; color: var(--ink); font-family: var(--sans); -webkit-font-smoothing: antialiased; font-optical-sizing: auto; }
.scene { position: absolute; inset: 0; }
.ic { display: block; color: var(--ink-2); }
.hdr, .cap, .dots { position: absolute; inset: 0; pointer-events: none; }
.hdr { z-index: 40; } .cap { z-index: 50; } .dots { z-index: 50; }
.em { color: var(--accent-text); }
.hw { display: inline-block; white-space: pre; }
.after-label { margin-top: 28px; }
.sw { display: inline-block; opacity: 0.42; }
.cta-copy { top: 680px; text-align: center; }
.cta-copy .display { margin-top: 44px; }
.cta-url-wrap { margin-top: 48px; }
.cta-sub { margin-top: 30px; font-size: 36px; }
.logo-big svg, .logo-big img { width: 84px; height: 84px; display: block; }
.logo-chip svg, .logo-chip img { width: 44px; height: 44px; display: block; }
.brand-chip { z-index: 45; }`;
}

function page({ duration, css, markup, script, fr, sprite }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1080, height=1920" />
<script src="gsap.min.js"></script>
<style>
${themeCss()}
/* ── the planner's ── */
${css}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${duration}" data-width="1080" data-height="1920">
${fr.before}
${sprite}
${markup}
${fr.after}
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
(function (tl) {
${script}
})(tl);
(function (tl) {
${fr.script}
})(tl);
window.__timelines["main"] = tl;
</script>
</body>
</html>
`;
}

function brief({ sb, ps, brand, icons }) {
  const fill = (s, k, v) => s.replaceAll(`{{${k}}}`, v);
  let p = fs.readFileSync(path.join(ROOT, "src", "hyperframes-prompt.md"), "utf8");
  const script = { title: sb.title, topic: sb.topic, scenes: sb.scenes };
  for (const [k, v] of Object.entries({
    BRAND: brand.name, TOPIC: sb.topic || sb.title || "", AUDIENCE: brand.audience, URL: brand.url,
    DURATION: String(r2(ps.duration)), KINDS: KINDS.join(", "), ICONS: icons.join(", "),
    PIC_X0: String(PICTURE.x0), PIC_X1: String(PICTURE.x1), PIC_Y0: String(PICTURE.y0), PIC_Y1: String(PICTURE.y1),
    CTA_X0: String(CTA_PICTURE.x0), CTA_X1: String(CTA_PICTURE.x1), CTA_Y0: String(CTA_PICTURE.y0), CTA_Y1: String(CTA_PICTURE.y1),
    PALETTE: Object.entries(PALETTE).map(([k, v]) => `${k} ${v}`).join(", "),
    TIMING: "```json\n" + JSON.stringify(timing(ps), null, 1) + "\n```",
    STORYBOARD: "```json\n" + JSON.stringify(script, null, 1) + "\n```",
  })) p = fill(p, k, v);
  return p;
}

/** `hyperframes check --json` in the project: { errors: [...], warnings: [...] } as short strings. */
async function check(proj) {
  // it exits 1 when it finds errors, with the report still on stdout; a spawn failure rejects (not the planner's fault)
  const out = await run(HF, ["check", proj, "--json"], { cwd: proj, anyExit: true });
  let j;
  try { j = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)); } catch { throw new Error(`hyperframes check didn't answer in JSON: ${out.slice(0, 300) || "(nothing on stdout)"}`); }
  const all = [];
  const visit = (x) => {
    if (Array.isArray(x)) return x.forEach(visit);
    if (!x || typeof x !== "object") return;
    if ((x.severity || x.level) && (x.message || x.rule || x.code)) all.push(x);
    Object.values(x).forEach(visit);
  };
  visit(j);
  const say = (f) => `${f.rule || f.code || ""}${f.selector ? ` ${f.selector}` : ""}${f.time != null ? ` at ${f.time}s` : ""}: ${f.message || ""}${f.fix ? ` Fix: ${f.fix}` : ""}`.trim();
  const uniq = (xs) => [...new Set(xs)];
  return {
    errors: uniq(all.filter((f) => /error/i.test(f.severity || f.level)).map(say)),
    warnings: uniq(all.filter((f) => /warn/i.test(f.severity || f.level)).map(say)),
  };
}

/**
 * What the planner's answer may not contain: it goes into a page that headless Chrome runs, so nothing that could
 * break out of its <style>/<script> wrapper, load another script or frame, or reach the network.
 */
function risky({ css = "", markup = "", script = "" }) {
  const all = `${css}\n${markup}\n${script}`.replace(/https?:\/\/www\.w3\.org\/[\w/.#-]*/g, "");
  const bad = [
    [/<\/?\s*script/i, "<script>"], [/<\/\s*style/i, "</style>"], [/<\s*(iframe|object|embed|link|meta|base)\b/i, "<iframe>/<object>/<embed>/<link>/<meta>/<base>"],
    [/https?:\/\/|\/\/[a-z0-9-]+\.[a-z]/i, "a URL"], [/@import/i, "@import"], [/\bfetch\s*\(|\bimport\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/i, "a network call"],
    [/\bon[a-z]+\s*=/i, "an inline event handler"], [/javascript:/i, "javascript: URL"],
  ];
  return bad.filter(([re]) => re.test(all)).map(([, what]) => what);
}

/**
 * Write, check and render the HyperFrames version of a timed story into `dir` (shorts/<slug>-hf/).
 * story: schedule()'s timeline story (with pace); voice: the narration. Returns { mp4, issues, project }.
 */
export async function renderHyperframes({ sb, story, voice, brand, sound = {}, dir, slug, model, fps = 60, tries = 3, silent = false }) {
  if (!hyperframesReady()) throw new Error("HyperFrames isn't installed here: run npm install in shorts-harness (it brings hyperframes and gsap)");
  const ps = paced(story);
  const proj = path.join(dir, "project");
  fs.mkdirSync(path.join(proj, "assets"), { recursive: true });
  fs.copyFileSync(GSAP, path.join(proj, "gsap.min.js"));
  fs.cpSync(path.join(ASSETS, "fonts"), path.join(proj, "assets", "fonts"), { recursive: true });
  const sprite = iconSprite();
  const fr = frame(ps, brand);
  const duration = r2(ps.duration);
  const index = path.join(proj, "index.html");
  const saved = path.join(proj, "composition.json");

  let answer = null, prompt = brief({ sb, ps, brand, icons: sprite.names }), found = null;
  // reuse a composition already written for this exact brief (same scenes, timing, brand and instructions):
  // a re-render, or after a failed render
  const key = crypto.createHash("sha256").update(prompt).digest("hex");
  if (fs.existsSync(saved)) {
    const prev = JSON.parse(fs.readFileSync(saved, "utf8"));
    if (prev.key === key) { answer = prev.answer; log("hyperframes: reusing the composition written for this storyboard and timing (delete project/composition.json to write it again)"); }
  }
  for (let attempt = 1; !found; attempt++) {
    if (!answer) {
      log(`hyperframes: asking ${plannerName()} to compose the picture${attempt > 1 ? ` (try ${attempt})` : ""}…`);
      answer = await askPlanner(prompt, SCHEMA, { model });
    }
    const unsafe = risky(answer);
    let c;
    if (unsafe.length) c = { errors: unsafe.map((u) => `not allowed in the composition: ${u} (no scripts, styles, frames or network: everything is inline in your three fields)`), warnings: [] };
    else {
      fs.writeFileSync(index, page({ duration, css: answer.css, markup: answer.markup, script: answer.script, fr, sprite: sprite.svg }));
      c = await check(proj);
    }
    if (!c.errors.length) {
      found = c;
      fs.writeFileSync(saved, JSON.stringify({ key, duration, answer }, null, 1));
      break;
    }
    log(`hyperframes: check found ${c.errors.length} error${c.errors.length === 1 ? "" : "s"}: ${c.errors.slice(0, 4).join(" | ").slice(0, 500)}`);
    if (attempt >= tries) throw new Error(`the HyperFrames composition still fails its check after ${tries} tries${unsafe.length ? "" : `; see ${path.relative(ROOT, index)}`}`);
    prompt = `${brief({ sb, ps, brand, icons: sprite.names })}\n\n## Your last answer failed HyperFrames' check\n\nFix every error and return the whole answer again (all four fields).\n\nErrors:\n${c.errors.map((e) => `- ${e}`).join("\n")}\n\nWarnings worth fixing:\n${c.warnings.slice(0, 12).map((e) => `- ${e}`).join("\n") || "- none"}\n\nYour last answer:\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``;
    answer = null;
  }
  if (found.warnings.length) log(`hyperframes: ${found.warnings.length} warning${found.warnings.length === 1 ? "" : "s"} from check (it still renders): ${found.warnings.slice(0, 5).join(" | ").slice(0, 600)}`);

  const mp4 = path.join(dir, `${slug}.mp4`), picture = path.join(dir, `${slug}.picture.mp4`);
  log(`hyperframes: rendering 1080×1920 at ${fps} fps…`);
  const started = Date.now();
  await run(HF, ["render", proj, "-o", picture, "-f", String(fps), "-q", "delivery", "--quiet"], { cwd: proj });
  log(`hyperframes: rendered in ${Math.round((Date.now() - started) / 1000)} s`);
  try {
    if (silent) { fs.renameSync(picture, mp4); }
    else {
      // the harness's own sound track, with effects on the cues the composition chose (film time → timeline time)
      const k = story.pace || 1;
      const cues = (answer.cues || []).filter((c) => KINDS.includes(c.kind) && c.t >= 0 && c.t <= ps.duration).map((c) => ({ t: c.t * k, kind: c.kind, gain: 0.9 }));
      const wav = path.join(dir, `${slug}.audio.wav`);
      const mixed = await soundtrack(story, cues, voice, wav, sound);
      log(`sound: ${mixed.lines} narration lines, ${mixed.sounds} effects`);
      await run("ffmpeg", ["-y", "-v", "error", "-i", picture, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", mp4]);
      fs.rmSync(wav, { force: true });
    }
  } finally {
    fs.rmSync(picture, { force: true });
  }
  return { mp4, issues: found.warnings.filter((w) => /overflow|clip|occlu|offscreen|off_frame|overlap|caption/i.test(w)), project: proj };
}
