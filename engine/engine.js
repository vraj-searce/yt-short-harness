// Shorts engine. window.STORY (a scheduled storyboard, see src/storyboard.mjs) is injected before this runs.
// Every frame is a pure function of t: window.renderAt(t) sets the DOM, render.mjs screenshots it.
"use strict";

const STORY = window.STORY;
const W = 1080, H = 1920;
const SAFE = { x0: 80, x1: 960, y0: 250, y1: 1420 };
const EXIT = 0.34; // seconds a scene takes to leave
const issues = (window.LAYOUT_ISSUES = []);
const facts = (window.FACTS = []); // what visual stages compute (owners, moved counts), for checking captions
/** Moments that make a sound, scene-relative while building: { scene, t, kind, gain }. render.mjs mixes them. */
const cues = (window.CUES = []);
const cue = (scene, t, kind, gain = 1) => { if (Number.isFinite(t) && t < 1e8) cues.push({ scene, t, kind, gain }); };

// ── time ─────────────────────────────────────────────────────────────────────────────────────────
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const prog = (t, a, b) => (b <= a ? (t >= b ? 1 : 0) : clamp((t - a) / (b - a)));
const lerp = (a, b, p) => a + (b - a) * p;
const ease = {
  outExpo: (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)),
  outQuart: (p) => 1 - Math.pow(1 - p, 4),
  outBack: (p) => 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2),
  inCubic: (p) => p * p * p,
  inOutCubic: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  inOutSine: (p) => -(Math.cos(Math.PI * p) - 1) / 2,
};
const NEVER = 1e9; // not Infinity: Infinity − Infinity is NaN, and a NaN style is silently dropped

// A deterministic wobble, so hand-drawn shapes look the same in every frame and every render.
function rng(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
}

// ── DOM helpers ──────────────────────────────────────────────────────────────────────────────────
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function el(tag, cls, parent, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  if (parent) parent.append(e);
  return e;
}
const SVGNS = "http://www.w3.org/2000/svg";
function svg(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.append(e);
  return e;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Text with *accent* and _underlined_ phrases, split into word spans for the reveal. */
function words(parent, text, cls) {
  const box = el("div", cls, parent);
  const parts = String(text || "").split(/(\*[^*]+\*|_[^_]+_)/).filter(Boolean);
  for (let part of parts) {
    const plain = !part.startsWith("*") && !part.startsWith("_");
    // Punctuation right after an emphasised phrase ("*Consistent hashing*: …") stays on the phrase's line.
    if (plain && /^\S/.test(part) && box.lastElementChild) {
      const prev = box.lastElementChild, lead = part.match(/^\S+/)[0];
      const keep = el("span", "", box);
      keep.style.whiteSpace = "nowrap";
      keep.append(prev);
      el("span", "w", keep).textContent = lead;
      part = part.slice(lead.length);
      if (!part) continue;
    }
    if (/^\s/.test(part) && plain) {
      box.append(document.createTextNode(" "));
      part = part.replace(/^\s+/, "");
      if (!part) continue;
    }
    const em = part.startsWith("*"), ul = part.startsWith("_");
    const inner = em || ul ? part.slice(1, -1) : part;
    let host = box;
    if (ul) {
      host = el("span", "ul em", box);
    }
    for (const w of inner.split(/(?<= )/)) {
      if (!w) continue;
      el("span", em ? "w em" : "w", host).textContent = w;
    }
    if (ul) {
      const s = svg("svg", { viewBox: "0 0 300 28", preserveAspectRatio: "none" }, host);
      svg("path", { d: "M4 17C70 8 160 5 296 11", pathLength: 1 }, s);
      svg("path", { d: "M16 23C102 15 196 13 288 18", pathLength: 1 }, s);
    }
  }
  return box;
}
/** Words rise in one after another; underlines draw once their phrase is in. */
function reveal(box, t, t0, { stagger = 0.06, dur = 0.8, dy = 40, blur = 9 } = {}) {
  const spans = $$(".w", box);
  spans.forEach((s, i) => {
    const p = ease.outExpo(prog(t, t0 + i * stagger, t0 + i * stagger + dur));
    s.style.opacity = p.toFixed(3);
    s.style.transform = `translateY(${((1 - p) * dy).toFixed(2)}px)`;
    const b = (1 - p) * blur;
    s.style.filter = b > 0.05 ? `blur(${b.toFixed(2)}px)` : "none";
  });
  $$(".ul", box).forEach((u) => {
    const idx = spans.indexOf($$(".w", u).pop());
    const a = t0 + idx * stagger + 0.35;
    $$("path", u).forEach((p, k) => drawPath(p, t, a + k * 0.15, a + 0.55 + k * 0.15));
  });
  return t0 + spans.length * stagger + dur * 0.6; // when the last word has (mostly) landed
}
function appear(e, t, t0, { dur = 0.75, dy = 26, scale = 1, blur = 0 } = {}) {
  const p = ease.outExpo(prog(t, t0, t0 + dur));
  e.style.opacity = p.toFixed(3);
  e.style.transform = `translateY(${((1 - p) * dy).toFixed(2)}px) scale(${lerp(scale, 1, p).toFixed(4)})`;
  const b = (1 - p) * blur;
  e.style.filter = b > 0.05 ? `blur(${b.toFixed(2)}px)` : "none";
  return p;
}
function drawPath(p, t, a, b) {
  const k = ease.outQuart(prog(t, a, b));
  p.style.strokeDasharray = "1 1";
  p.style.strokeDashoffset = (1 - k).toFixed(4);
  p.style.opacity = k > 0 ? 1 : 0;
}
/** Shrink a text block until it fits its height (layout only; transforms don't count). */
function fit(box, maxH, minPx, where) {
  let size = parseFloat(getComputedStyle(box).fontSize);
  while (box.scrollHeight > maxH && size > minPx) {
    size -= 4;
    box.style.fontSize = `${size}px`;
  }
  if (box.scrollHeight > maxH) issues.push(`${where}: text overflows its ${maxH}px box even at ${size}px`);
  return box.offsetHeight;
}

// ── narration captions: the spoken words a phrase at a time, the word being said lit ────────────────
/** Split timed words into short phrases that read at a glance: break at punctuation, ~5 words or ~28 characters. */
function phrases(words) {
  // Clauses end at punctuation; a long clause splits into even parts (never a lone last word), and a
  // short clause joins its neighbour when they fit on a line together.
  const clauses = [];
  let cur = [];
  for (const w of words) { cur.push(w); if (/[.?!,;:]$/.test(w.text)) { clauses.push(cur); cur = []; } }
  if (cur.length) clauses.push(cur);
  const chars = (ws) => ws.map((x) => x.text).join(" ").length;
  const out = [];
  for (const c of clauses) {
    const prev = out[out.length - 1];
    if (prev && (c.length <= 2 || prev.length <= 2) && prev.length + c.length <= 6 && chars(prev) + chars(c) <= 30) { prev.push(...c); continue; }
    const parts = Math.max(Math.ceil(c.length / 5), Math.ceil(chars(c) / 32)); // about a line at 52 px
    for (let k = 0; k < parts; k++) {
      const a = Math.round((k * c.length) / parts), b = Math.round(((k + 1) * c.length) / parts);
      if (b > a) out.push(c.slice(a, b));
    }
  }
  return out;
}
/**
 * Captions for one spoken line ({ at, dur, words }, times relative to the scene) at `top`. render(t, until)
 * shows the phrase being said, lights the word being said, and dims the words still to come.
 */
function subtitles(parent, voice, top, { whole = false } = {}) {
  // whole: the line as one caption that stays up until `until` (a question stays while the viewer thinks)
  const groups = (whole ? [voice.words || []].filter((ws) => ws.length) : phrases(voice.words || [])).map((ws) => {
    const box = el("div", "subs", parent);
    box.style.top = `${top}px`;
    const spans = ws.map((w) => { const sp = el("span", "sw", box); sp.textContent = w.text + " "; return { sp, a: voice.at + w.start, b: voice.at + w.end }; });
    fit(box, 150, 40, "caption");
    return { box, spans, a: spans[0].a };
  });
  groups.forEach((g, k) => (g.b = k + 1 < groups.length ? groups[k + 1].a : whole ? Infinity : voice.at + voice.dur + 0.45));
  return (t, until = 1e9) => groups.forEach((g) => {
    const on = t >= g.a - 0.04 && t < Math.min(g.b, until);
    g.box.style.display = on ? "block" : "none";
    if (!on) return;
    const p = ease.outQuart(prog(t, g.a - 0.04, g.a + 0.14));
    g.box.style.opacity = p.toFixed(3);
    g.box.style.transform = `translateY(${((1 - p) * 10).toFixed(1)}px)`;
    for (const w of g.spans) {
      const said = t >= w.a, now = said && t < w.b;
      w.sp.style.opacity = said ? "1" : "0.42";
      w.sp.style.color = now ? "var(--accent-text)" : "";
    }
  });
}

// ── hand-drawn shapes ────────────────────────────────────────────────────────────────────────────
function sketchRect(x, y, w, h, seed) {
  const r = rng(seed), j = () => (r() - 0.5) * 6, rad = 26;
  return `M${x + rad + j()} ${y + j()} L${x + w - rad + j()} ${y + j()} Q${x + w + j()} ${y + j()} ${x + w + j()} ${y + rad + j()}` +
    ` L${x + w + j()} ${y + h - rad + j()} Q${x + w + j()} ${y + h + j()} ${x + w - rad + j()} ${y + h + j()}` +
    ` L${x + rad + j()} ${y + h + j()} Q${x + j()} ${y + h + j()} ${x + j()} ${y + h - rad + j()}` +
    ` L${x + j()} ${y + rad + j()} Q${x + j()} ${y + j()} ${x + rad + 6 + j()} ${y - 2 + j()}`;
}
function ellipse(x0, y0, x1, y1, { pad = 22, seed = "e" } = {}) {
  const r = rng(seed);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2 + pad, ry = (y1 - y0) / 2 + pad * 0.75;
  const tilt = (r() - 0.5) * 0.12, phase = r() * 6, n = 96, sweep = Math.PI * 2.18, start = -Math.PI * 0.62;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (i / n) * sweep;
    const k = 1 + 0.025 * Math.sin(a * 2 + phase) + 0.05 * (i / n) ** 2;
    const x = Math.cos(a) * rx * k, y = Math.sin(a) * ry * k;
    pts.push([cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt)]);
  }
  return "M" + pts.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join(" L");
}
const crossPath = (x0, y0, x1, y1) => `M${x0 + 10} ${y0 + 8} L${x1 - 8} ${y1 - 10} M${x1 - 10} ${y0 + 10} L${x0 + 8} ${y1 - 8}`;
const checkPath = (x, y, s = 1) => `M${x} ${y + 18 * s} L${x + 18 * s} ${y + 38 * s} L${x + 56 * s} ${y - 8 * s}`;
const underPath = (x0, x1, y) => `M${x0 - 6} ${y + 2} C${lerp(x0, x1, 0.3)} ${y - 5} ${lerp(x0, x1, 0.7)} ${y - 3} ${x1 + 8} ${y - 6}`;
const penColor = (m, fallback) => ((m.color || fallback) === "accent" ? "var(--accent)" : "var(--pen)");

/** A mark (circle, cross, check, note, underline, glow) around a box, drawn into an SVG. */
function addMark(layer, m, box, seed, avoid = []) {
  const [x0, y0, x1, y1] = box;
  const g = svg("g", {}, layer);
  const color = penColor(m, m.type === "check" || m.type === "glow" ? "accent" : "pen");
  const parts = [];
  const stroke = (d) => {
    const p = svg("path", { d, pathLength: 1, class: "pen-stroke" }, g);
    p.style.stroke = color;
    parts.push(p);
  };
  if (m.type === "circle") stroke(ellipse(x0, y0, x1, y1, { seed }));
  if (m.type === "cross") stroke(crossPath(x0, y0, x1, y1));
  if (m.type === "check") {
    // On a node, the check sits on its top-right corner; on a bar (m.beside), just past its end.
    const vbw = (layer.ownerSVGElement || layer).viewBox.baseVal.width || 960;
    stroke(m.beside && x1 + 80 < vbw ? checkPath(x1 + 18, (y0 + y1) / 2 - 24, 0.9) : checkPath(x1 - 30, y0 - 46));
  }
  if (m.type === "underline") stroke(underPath(x0, x1, y1 + 12));
  let note = null;
  if (m.text || m.type === "note") {
    // Try beside the box, then above and below it; take the first spot that's on screen and clear of
    // every other box (or, failing that, the one that overlaps least).
    const vb = (layer.ownerSVGElement || layer).viewBox.baseVal;
    const limitW = vb.width || 960, limitH = vb.height || 1920;
    note = svg("text", { class: "pen-note", x: 0, y: 0 }, g);
    note.textContent = m.text || "";
    note.style.fill = color;
    const w = note.getComputedTextLength ? note.getComputedTextLength() : String(m.text).length * 18, h = 46;
    const cy = (y0 + y1) / 2, cx = (x0 + x1) / 2;
    const spots = [
      { x: x1 + 34, y: cy + 14, a: "start", r: [x1 + 34, cy - 26, x1 + 34 + w, cy + 20] },
      { x: x0 - 34, y: cy + 14, a: "end", r: [x0 - 34 - w, cy - 26, x0 - 34, cy + 20] },
      { x: cx, y: y0 - 26, a: "middle", r: [cx - w / 2, y0 - 26 - h + 8, cx + w / 2, y0 - 18] },
      { x: cx, y: y1 + 52, a: "middle", r: [cx - w / 2, y1 + 14, cx + w / 2, y1 + 60] },
    ];
    const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    const cost = (sp) => {
      const off = sp.r[0] < 8 || sp.r[2] > limitW - 8 || sp.r[1] < 4 || sp.r[3] > limitH - 4 ? 1e7 : 0;
      return off + avoid.reduce((sum, b) => sum + overlap(sp.r, [b[0] - 8, b[1] - 8, b[2] + 8, b[3] + 8]), 0);
    };
    const best = spots.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    note.setAttribute("x", best.x);
    note.setAttribute("y", best.y);
    note.setAttribute("text-anchor", best.a);
  }
  let glow = null;
  if (m.type === "glow") {
    glow = svg("rect", { x: x0 - 8, y: y0 - 8, width: x1 - x0 + 16, height: y1 - y0 + 16, rx: 30, class: "sk-fill" }, g);
    glow.style.filter = "drop-shadow(0 0 24px oklch(0.73 0.148 292 / 0.7))";
    layer.prepend(g); // under the box strokes
  }
  return (t, a, until = NEVER) => {
    const out = 1 - prog(t, until, until + 0.3);
    parts.forEach((p, k) => drawPath(p, t, a + k * 0.12, a + 0.55 + k * 0.12));
    g.style.opacity = out.toFixed(3);
    if (note) {
      const p = ease.outQuart(prog(t, a + 0.3, a + 0.75));
      note.style.opacity = p.toFixed(3);
      note.style.transform = `translateY(${((1 - p) * 10).toFixed(1)}px)`;
    }
    if (glow) glow.style.opacity = ease.inOutSine(prog(t, a, a + 0.5)).toFixed(3);
  };
}

// ── scenes ───────────────────────────────────────────────────────────────────────────────────────
const root = $("#scenes");
/** A scene's root, shown while it's built so its text can be measured and fitted. */
function sceneRoot() {
  const s = el("div", "scene", root);
  s.style.display = "block";
  return s;
}
const assetUrl = (src) => (STORY.assets && STORY.assets[src]) || src;

function hookScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  const text = words(copy, d.text, "display xl");
  const h = fit(text, 760, 72, `scene ${i} text`);
  let sub = null;
  if (d.sub) sub = words(copy, d.sub, "body");
  if (sub) sub.style.marginTop = "40px";
  const total = h + (sub ? sub.offsetHeight + 40 : 0);
  copy.style.top = `${Math.round(SAFE.y0 + (SAFE.y1 - SAFE.y0 - total) / 2 - 40)}px`;
  return { el: s, render(t) {
    const end = reveal(text, t, 0.15, { stagger: 0.075, dur: 0.85, dy: 48 });
    if (sub) reveal(sub, t, end + 0.15, { stagger: 0.03, dur: 0.7, dy: 16, blur: 5 });
  } };
}

function titleScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  copy.style.textAlign = "center";
  const brand = el("div", "brand-big", copy, `<img src="${esc(assetUrl(STORY.theme.logo))}" alt=""><span>${esc(STORY.theme.name)}</span>`);
  const head = words(copy, d.headline, "display xl");
  head.style.marginTop = "56px";
  fit(head, 700, 72, `scene ${i} headline`);
  let sub = null;
  if (d.sub) { sub = words(copy, d.sub, "body"); sub.style.marginTop = "44px"; }
  copy.style.top = `${Math.round(SAFE.y0 + (SAFE.y1 - SAFE.y0 - copy.offsetHeight) / 2 - 30)}px`;
  return { el: s, chip: false, render(t) {
    appear(brand, t, 0.1, { dur: 0.9, dy: 22, scale: 0.94 });
    const end = reveal(head, t, 0.45, { stagger: 0.07, dur: 0.9, dy: 50 });
    if (sub) reveal(sub, t, end + 0.25, { stagger: 0.035, dur: 0.75, dy: 16, blur: 5 });
  } };
}

function textScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  let label = null;
  if (d.label) label = el("div", "label", copy, `<span class="label-text">${esc(d.label)}</span>`);
  const head = words(copy, d.headline, "display lg");
  if (label) head.style.marginTop = "34px";
  fit(head, 640, 60, `scene ${i} headline`);
  let body = null, chip = null;
  if (d.body) { body = words(copy, d.body, "body"); body.style.marginTop = "40px"; fit(body, 420, 32, `scene ${i} body`); }
  if (d.chip) { chip = el("div", "chip", copy); chip.textContent = d.chip; chip.style.marginTop = "44px"; }
  copy.style.top = `${Math.round(SAFE.y0 + (SAFE.y1 - SAFE.y0 - copy.offsetHeight) / 2 - 30)}px`;
  return { el: s, render(t) {
    if (label) appear(label, t, 0.05, { dur: 0.7, dy: 0 });
    const end = reveal(head, t, 0.2, { stagger: 0.06, dur: 0.85, dy: 44 });
    let b = end;
    if (body) b = reveal(body, t, end + 0.1, { stagger: 0.025, dur: 0.7, dy: 16, blur: 5 });
    if (chip) appear(chip, t, b + 0.15, { dur: 0.7, dy: 14, scale: 0.95 });
  } };
}

function diagramScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  copy.style.top = `${SAFE.y0 + 40}px`;
  let label = null;
  if (d.label) label = el("div", "label", copy, `<span class="label-text">${esc(d.label)}</span>`);
  let head = null;
  if (d.headline) { head = words(copy, d.headline, "display md"); if (label) head.style.marginTop = "30px"; fit(head, 330, 52, `scene ${i} headline`); }
  const top = SAFE.y0 + 40 + copy.offsetHeight + 70;
  const captionH = d.caption ? 210 : 0;
  const areaH = SAFE.y1 + 60 - top - captionH;

  // Layout: explicit col/row, else a row of up to 3 or a column for longer chains.
  const nodes = d.nodes.map((n, k) => ({ ...n, k }));
  const vertical = d.layout === "vertical" || (d.layout !== "horizontal" && nodes.length > 3 && !nodes.some((n) => n.col !== undefined));
  nodes.forEach((n, k) => {
    if (n.col === undefined || n.row === undefined) {
      if (vertical) { n.col = 0; n.row = k; } else { n.col = k % 3; n.row = Math.floor(k / 3); }
    }
  });
  const ring = d.layout === "ring";
  const cols = ring ? 3 : Math.max(...nodes.map((n) => n.col)) + 1, rows = ring ? 1 : Math.max(...nodes.map((n) => n.row)) + 1;
  let k = 1, pos, R = 0, rc = null;
  if (ring) {
    // Around a circle, clockwise from the top: hash rings, gossip, leader election.
    R = Math.min(330, areaH / 2 - 90);
    rc = { x: 480, y: areaH / 2 };
    const bw = 236, bh = 100;
    pos = new Map(nodes.map((n, j) => {
      const a = -Math.PI / 2 + (j / nodes.length) * Math.PI * 2;
      n.angle = a;
      return [n.id, { x: rc.x + Math.cos(a) * R - bw / 2, y: rc.y + Math.sin(a) * R - bh / 2, w: bw, h: bh }];
    }));
  } else {
    const bw = cols >= 3 ? 270 : cols === 2 ? 340 : 420, bh = cols >= 3 ? 120 : 136, gx = cols >= 3 ? 70 : 150, gy = 170;
    const needW = cols * bw + (cols - 1) * gx, needH = rows * bh + (rows - 1) * gy + 70;
    k = Math.min(1, 960 / needW, areaH / needH);
    if (k < 0.62) issues.push(`scene ${i}: diagram scaled to ${(k * 100).toFixed(0)}%; fewer nodes would read better`);
    const ox = 480 - (needW * k) / 2, oy = Math.max(0, (areaH - needH * k) / 2) + 46 * k;
    pos = new Map(nodes.map((n) => [n.id, { x: ox + n.col * (bw + gx) * k, y: oy + n.row * (bh + gy) * k, w: bw * k, h: bh * k }]));
  }

  const sv = svg("svg", { class: "sketch", viewBox: `0 0 960 ${areaH}`, width: 960, height: areaH });
  s.append(sv);
  sv.style.top = `${top}px`;
  const layer = svg("g", {}, sv);
  const drawn = [];
  let clock = 0.55 + (head ? 0.5 : 0);
  const appearAt = new Map();
  if (ring) {
    const circle = svg("path", { d: ellipse(rc.x - R, rc.y - R, rc.x + R, rc.y + R, { pad: 0, seed: `ring${i}` }), pathLength: 1, class: "sk-box" }, layer);
    circle.style.opacity = 0.75;
    const at = clock;
    clock += 0.5;
    drawn.push((t) => drawPath(circle, t, at, at + 0.9));
  }
  for (const n of nodes) {
    const p = pos.get(n.id);
    const g = svg("g", {}, layer);
    let bgRect = null;
    if (ring) { bgRect = svg("rect", { x: p.x, y: p.y, width: p.w, height: p.h, rx: 24 }, g); bgRect.style.fill = "var(--bg)"; }
    const path = svg("path", { d: sketchRect(p.x, p.y, p.w, p.h, n.id), pathLength: 1, class: "sk-box" }, g);
    const label = svg("text", { x: p.x + p.w / 2, y: p.y + p.h / 2, class: "sk-label" }, g);
    label.textContent = n.label;
    label.style.fontSize = `${Math.round((cols >= 3 ? 34 : 40) * Math.min(1, k * 1.08))}px`;
    let kind = null;
    // The kind tag sits on the box's top-left corner, as the app's badges do, clear of arrows into the top.
    if (n.kind) { kind = svg("text", { x: p.x + 8, y: p.y - 14 * k, class: "sk-kind", "text-anchor": "start" }, g); kind.textContent = n.kind; }
    const at = n.at ?? clock;
    clock = Math.max(clock, at + 0.45);
    appearAt.set(n.id, at + 0.5);
    drawn.push((t) => {
      drawPath(path, t, at, at + 0.6);
      if (bgRect) bgRect.style.opacity = ease.outQuart(prog(t, at, at + 0.3)).toFixed(3);
      const q = ease.outQuart(prog(t, at + 0.35, at + 0.7));
      label.style.opacity = q.toFixed(3);
      if (kind) kind.style.opacity = q.toFixed(3);
    });
  }
  for (const e of d.edges || []) {
    if (ring) {
      // On a ring, an edge is a clockwise arc inside the circle from one node to the next.
      const na = nodes.find((n) => n.id === e.from), nb = nodes.find((n) => n.id === e.to);
      let a0 = na.angle + 0.16, a1 = nb.angle - 0.16;
      while (a1 <= a0) a1 += Math.PI * 2;
      const r2 = R * 0.72, steps = 40, pts = [];
      for (let q = 0; q <= steps; q++) { const a = lerp(a0, a1, q / steps); pts.push([rc.x + Math.cos(a) * r2, rc.y + Math.sin(a) * r2]); }
      const [ex, ey] = pts[pts.length - 1], [px, py] = pts[pts.length - 3];
      const ang = Math.atan2(ey - py, ex - px), hl = 18;
      const headD = `M${(ex - hl * Math.cos(ang - 0.45)).toFixed(1)} ${(ey - hl * Math.sin(ang - 0.45)).toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${(ex - hl * Math.cos(ang + 0.45)).toFixed(1)} ${(ey - hl * Math.sin(ang + 0.45)).toFixed(1)}`;
      const p = svg("path", { d: "M" + pts.map((v) => v.map((n) => n.toFixed(1)).join(" ")).join(" L") + " " + headD, pathLength: 1, class: "sk-edge" }, layer);
      p.style.stroke = "var(--accent-text)";
      let lab = null;
      if (e.label) {
        const am = (a0 + a1) / 2;
        lab = svg("text", { x: rc.x + Math.cos(am) * R * 0.48, y: rc.y + Math.sin(am) * R * 0.48 + 10, class: "sk-edge-label" }, layer);
        lab.textContent = e.label;
      }
      const at = e.at ?? Math.max(appearAt.get(e.from), appearAt.get(e.to)) - 0.1;
      clock = Math.max(clock, at + 0.5);
      drawn.push((t) => { drawPath(p, t, at, at + 0.7); if (lab) lab.style.opacity = ease.outQuart(prog(t, at + 0.4, at + 0.8)).toFixed(3); });
      continue;
    }
    const a = pos.get(e.from), b = pos.get(e.to);
    const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
    const horizontal = Math.abs(bcx - acx) > Math.abs(bcy - acy);
    const sx = horizontal ? (bcx > acx ? a.x + a.w + 10 : a.x - 10) : acx, sy = horizontal ? acy : (bcy > acy ? a.y + a.h + 10 : a.y - 10);
    const ex = horizontal ? (bcx > acx ? b.x - 12 : b.x + b.w + 12) : bcx, ey = horizontal ? bcy : (bcy > acy ? b.y - 12 : b.y + b.h + 12);
    const r = rng(e.from + e.to), bend = (r() - 0.5) * 14;
    const mx = (sx + ex) / 2 + (horizontal ? 0 : bend), my = (sy + ey) / 2 + (horizontal ? bend : 0);
    const ang = Math.atan2(ey - my, ex - mx), hl = 18;
    const head = `M${(ex - hl * Math.cos(ang - 0.45)).toFixed(1)} ${(ey - hl * Math.sin(ang - 0.45)).toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${(ex - hl * Math.cos(ang + 0.45)).toFixed(1)} ${(ey - hl * Math.sin(ang + 0.45)).toFixed(1)}`;
    const p = svg("path", { d: `M${sx.toFixed(1)} ${sy.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)} ${head}`, pathLength: 1, class: "sk-edge" }, layer);
    let lab = null;
    if (e.label) {
      lab = svg("text", { x: mx + (horizontal ? 0 : 26), y: my + (horizontal ? -30 : 12), class: "sk-edge-label", "text-anchor": horizontal ? "middle" : "start" }, layer);
      lab.textContent = e.label;
    }
    const at = e.at ?? Math.max(appearAt.get(e.from), appearAt.get(e.to)) - 0.1;
    clock = Math.max(clock, at + 0.35);
    drawn.push((t) => {
      drawPath(p, t, at, at + 0.45);
      if (lab) lab.style.opacity = ease.outQuart(prog(t, at + 0.3, at + 0.7)).toFixed(3);
    });
  }
  const marks = (d.marks || []).map((m, j) => {
    const p = pos.get(m.node) || [...pos.values()][0];
    const at = m.at ?? clock + 0.45 + j * 1.0;
    const boxes = [...pos.values()].map((q) => [q.x, q.y - 22, q.x + q.w, q.y + q.h]);
    const draw = addMark(layer, m, [p.x, p.y, p.x + p.w, p.y + p.h], `${i}-${j}`, boxes);
    return (t) => draw(t, at, m.until ?? NEVER);
  });
  const marksEnd = (d.marks || []).length ? Math.max(...(d.marks || []).map((m, j) => m.at ?? clock + 0.45 + j * 1.0)) + 0.8 : clock + 0.3;
  let cap = null;
  if (d.caption) {
    cap = words(s, d.caption, "body");
    cap.classList.add("copy");
    cap.style.top = `${top + areaH + 40}px`;
    cap.style.color = "var(--ink-2)";
    fit(cap, 160, 30, `scene ${i} caption`);
  }
  return { el: s, render(t) {
    if (label) appear(label, t, 0.05, { dur: 0.7, dy: 0 });
    if (head) reveal(head, t, 0.15, { stagger: 0.055, dur: 0.8, dy: 36 });
    drawn.forEach((f) => f(t));
    marks.forEach((f) => f(t));
    if (cap) reveal(cap, t, Math.min(marksEnd, d.duration - 2.2), { stagger: 0.03, dur: 0.7, dy: 16, blur: 5 });
  } };
}

function listScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  let label = null;
  if (d.label) label = el("div", "label", copy, `<span class="label-text">${esc(d.label)}</span>`);
  const head = words(copy, d.headline, "display md");
  if (label) head.style.marginTop = "30px";
  fit(head, 360, 52, `scene ${i} headline`);
  const ul = el("ul", "items", copy);
  ul.style.marginTop = "64px";
  const lis = d.items.map((it, k) => {
    const li = el("li", "", ul);
    el("span", "num", li).textContent = d.numbered === false ? "•" : String(k + 1);
    words(li, it, "");
    return li;
  });
  fit(ul, 760, 30, `scene ${i} items`);
  copy.style.top = `${Math.round(SAFE.y0 + (SAFE.y1 - SAFE.y0 - copy.offsetHeight) / 2 - 20)}px`;
  return { el: s, render(t) {
    if (label) appear(label, t, 0.05, { dur: 0.7, dy: 0 });
    const end = reveal(head, t, 0.15, { stagger: 0.055, dur: 0.8, dy: 36 });
    const step = Math.max(0.7, (d.duration - end - 1.4) / lis.length);
    lis.forEach((li, k) => {
      const a = end + 0.25 + k * step;
      appear($(".num", li), t, a, { dur: 0.6, dy: 0, scale: 0.6 });
      reveal($("div", li), t, a + 0.08, { stagger: 0.035, dur: 0.7, dy: 20, blur: 6 });
    });
  } };
}

function compareScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  const head = words(copy, d.headline, "display md");
  fit(head, 330, 52, `scene ${i} headline`);
  const cards = [["left", d.left, "bad"], ["right", d.right, "good"]].map(([side, c, tone]) => {
    const card = el("div", `card ${c.tone || tone}`, copy);
    card.style.marginTop = side === "left" ? "56px" : "30px";
    const t = c.tone || tone;
    el("h3", "", card, `<span class="mark">${t === "bad" ? "✕" : t === "good" ? "✓" : "•"}</span><span>${esc(c.title || (t === "bad" ? "Without it" : "With it"))}</span>`);
    const list = el("ul", "", card);
    const items = (c.items || []).map((it) => { const li = el("li", "", list); li.textContent = it; return li; });
    return { card, items };
  });
  fit(copy, SAFE.y1 - SAFE.y0, 0, `scene ${i} compare`);
  copy.style.top = `${Math.round(SAFE.y0 + Math.max(0, (SAFE.y1 - SAFE.y0 - copy.offsetHeight) / 2) - 20)}px`;
  return { el: s, render(t) {
    const end = reveal(head, t, 0.15, { stagger: 0.055, dur: 0.8, dy: 36 });
    const half = (d.duration - end - 1) / 2;
    cards.forEach(({ card, items }, k) => {
      const a = end + 0.2 + k * half;
      appear(card, t, a, { dur: 0.8, dy: 40, scale: 0.97 });
      items.forEach((li, j) => appear(li, t, a + 0.35 + j * 0.35, { dur: 0.6, dy: 14 }));
    });
  } };
}

function statScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  copy.style.textAlign = "center";
  const value = el("div", "stat-value", copy);
  // Count up only plain amounts ("20,000", "99.9%", "5 ms"), not ratios or formulas ("1/N").
  const m = /[\/^]/.test(String(d.value)) ? null : String(d.value).match(/^([^0-9]*)([0-9][0-9,]*\.?[0-9]*)(.*)$/);
  const label = words(copy, d.label, "display md");
  label.style.marginTop = "34px";
  fit(label, 300, 48, `scene ${i} label`);
  let sub = null;
  if (d.sub) { sub = words(copy, d.sub, "body"); sub.style.marginTop = "28px"; }
  copy.style.top = `${Math.round(SAFE.y0 + (SAFE.y1 - SAFE.y0 - copy.offsetHeight) / 2 - 40)}px`;
  value.textContent = d.value;
  return { el: s, render(t) {
    const p = ease.outExpo(prog(t, 0.2, 1.5));
    if (m) {
      const target = parseFloat(m[2].replace(/,/g, "")), decimals = (m[2].split(".")[1] || "").length;
      const v = (target * p).toFixed(decimals);
      value.textContent = m[1] + (m[2].includes(",") ? Number(v).toLocaleString("en-US") : v) + m[3];
    }
    appear(value, t, 0.1, { dur: 0.9, dy: 30, scale: 0.9, blur: 8 });
    const end = reveal(label, t, 0.8, { stagger: 0.06, dur: 0.8, dy: 30 });
    if (sub) reveal(sub, t, end + 0.2, { stagger: 0.03, dur: 0.7, dy: 14, blur: 5 });
  } };
}

/** Image, video and footage: a framed shot with a camera, a spotlight and marks. Boxes are 0–1 fractions. */
function mediaScene(d, i) {
  const s = sceneRoot();
  const media = STORY.media[i];
  const full = d.layout === "full";
  let head = null, label = null, copyH = 0;
  const copy = el("div", "copy", s);
  copy.style.top = `${SAFE.y0 + 40}px`;
  copy.style.zIndex = 3;
  if (d.label) label = el("div", "label", copy, `<span class="label-text">${esc(d.label)}</span>`);
  if (d.headline) { head = words(copy, d.headline, "display md"); if (label) head.style.marginTop = "30px"; fit(head, 330, 52, `scene ${i} headline`); }
  copyH = copy.offsetHeight;
  const rect = full ? { x: 0, y: 0, w: W, h: H } : { x: 60, y: SAFE.y0 + 40 + copyH + 60, w: 960, h: 0 };
  if (!full) rect.h = Math.min(1000, SAFE.y1 + 40 - rect.y, Math.round(rect.w * (media.h / media.w)));
  if (!full && rect.h < 420) issues.push(`scene ${i}: the media panel is only ${Math.round(rect.h)}px tall; shorten the headline`);
  const capBelow = !full && d.caption && rect.h < 760;
  if (!full) {
    const room = SAFE.y1 + 40 - rect.y - rect.h - (capBelow ? 200 : 0);
    if (room > 0) rect.y += Math.round(room / 2);
  }
  if (!full) { const glow = el("div", "panel-glow", s); Object.assign(glow.style, { left: `${rect.x - 120}px`, top: `${rect.y - 120}px`, width: `${rect.w + 240}px`, height: `${rect.h + 240}px` }); }
  const panel = el("div", full ? "panel full" : "panel", s);
  Object.assign(panel.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
  if (full) el("div", "scrim", s).style.zIndex = 2;
  const cam = el("div", "cam", panel);
  Object.assign(cam.style, { width: `${media.w}px`, height: `${media.h}px` });
  const img = el("img", "", cam);
  const focus = el("div", "focus", panel);
  const marksSvg = svg("svg", { class: "panel-marks", viewBox: `0 0 ${rect.w} ${rect.h}`, width: rect.w, height: rect.h }, panel);
  let cap = null;
  if (d.caption && capBelow) {
    cap = words(s, d.caption, "body copy");
    cap.style.top = `${rect.y + rect.h + 44}px`;
    cap.style.color = "var(--ink-2)";
    fit(cap, 180, 30, `scene ${i} caption`);
  } else if (d.caption) { cap = el("div", "panel-caption", panel); words(cap, d.caption, ""); }
  const regions = media.regions || {};
  const boxOf = (m) => m.box || regions[m.region] || null;
  const camKeys = d.cam && d.cam.length ? d.cam : [[0, 0.5, 0.5, 1.0], [d.duration, 0.5, 0.5, 1.08]];
  const camAt = (x) => {
    if (x <= camKeys[0][0]) return camKeys[0].slice(1);
    for (let k = 1; k < camKeys.length; k++) {
      const a = camKeys[k - 1], b = camKeys[k];
      if (x <= b[0]) { const p = ease.inOutCubic((x - a[0]) / (b[0] - a[0])); return [lerp(a[1], b[1], p), lerp(a[2], b[2], p), lerp(a[3], b[3], p)]; }
    }
    return camKeys[camKeys.length - 1].slice(1);
  };
  const markList = (d.marks || []).map((m, j) => ({ m, j, at: m.at ?? 1.2 + j * 1.2 }));
  return { el: s, chip: !full, render(t) {
    if (label) appear(label, t, 0.05, { dur: 0.7, dy: 0 });
    if (head) reveal(head, t, 0.15, { stagger: 0.055, dur: 0.8, dy: 36 });
    const pin = appear(panel, t, 0.25, { dur: 0.9, dy: full ? 0 : 60, scale: full ? 1.04 : 0.96 });
    // source frame
    const src = media.kind === "image" ? media.url : frameUrl(media, d, t);
    if (img.dataset.src !== src) { img.dataset.src = src; img.src = src; pending.push(img.decode().catch(() => {})); }
    // camera: centre (fractions) and zoom (1 = cover the panel)
    const [cx, cy, zoom] = camAt(t);
    const sc = Math.max(rect.w / media.w, rect.h / media.h) * zoom;
    const vw = rect.w / sc, vh = rect.h / sc;
    const x0 = clamp(cx * media.w - vw / 2, 0, Math.max(0, media.w - vw)), y0 = clamp(cy * media.h - vh / 2, 0, Math.max(0, media.h - vh));
    cam.style.transform = `matrix(${sc.toFixed(5)},0,0,${sc.toFixed(5)},${(-x0 * sc).toFixed(2)},${(-y0 * sc).toFixed(2)})`;
    const toPanel = (b) => [(b[0] * media.w - x0) * sc, (b[1] * media.h - y0) * sc, (b[2] * media.w - x0) * sc, (b[3] * media.h - y0) * sc];
    // spotlight
    let best = null;
    for (const f of d.focus || []) {
      const b = boxOf(f); if (!b) continue;
      const a = f.at ?? 1.0, u = f.until ?? d.duration - 0.4;
      const p = ease.inOutSine(prog(t, a, a + 0.45)) * (1 - ease.inOutSine(prog(t, u - 0.35, u)));
      if (p > 0.001 && (!best || p > best.p)) best = { r: toPanel(b), p };
    }
    if (best) Object.assign(focus.style, { left: `${best.r[0] - 12}px`, top: `${best.r[1] - 12}px`, width: `${best.r[2] - best.r[0] + 24}px`, height: `${best.r[3] - best.r[1] + 24}px`, opacity: best.p.toFixed(3) });
    else focus.style.opacity = "0";
    // marks follow the camera, so they're rebuilt each frame
    marksSvg.innerHTML = "";
    for (const { m, j, at } of markList) {
      const b = boxOf(m); if (!b || t < at) continue;
      addMark(marksSvg, m, toPanel(b), `${i}-${j}`)(t, at, m.until ?? NEVER);
    }
    if (cap && capBelow) reveal(cap, t, Math.min(1.4, d.duration * 0.3), { stagger: 0.03, dur: 0.7, dy: 16, blur: 5 });
    else if (cap) appear(cap, t, Math.min(1.6, d.duration * 0.35), { dur: 0.7, dy: 20 });
    panel.style.opacity = pin.toFixed(3);
  } };
}
function frameUrl(media, d, t) {
  const ft = (d.trim ? d.trim[0] : 0) + t * (d.speed || 1);
  const fr = media.frames;
  let lo = 0, hi = fr.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fr[mid][0] <= ft) lo = mid; else hi = mid - 1; }
  return media.dir + fr[lo][1];
}

function ctaScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  copy.style.textAlign = "center";
  // the subject's own picture above the brand (an icon from icons.js), so the close isn't only words
  let pic = null;
  if (d.icon && ICONS[d.icon]) {
    const holder = el("div", "cta-pic", copy);
    const sv = svg("svg", { viewBox: "0 0 200 200", width: 200, height: 200 }, holder);
    pic = icon(sv, d.icon, 100, 100, 180);
    pic.p.style.stroke = "var(--accent)";
    pic.p.style.strokeWidth = "2.6";
  }
  const brand = el("div", "brand-big", copy, `<img src="${esc(assetUrl(STORY.theme.logo))}" alt=""><span>${esc(STORY.theme.name)}</span>`);
  if (pic) brand.style.marginTop = "40px";
  const head = words(copy, d.headline, "display lg");
  head.style.marginTop = "56px";
  fit(head, 560, 60, `scene ${i} headline`);
  const urlWrap = el("div", "", copy);
  urlWrap.style.marginTop = "64px";
  const url = el("div", "cta-url", urlWrap);
  url.textContent = d.url || STORY.theme.url;
  let sub = null;
  if (d.sub) { sub = el("div", "body", copy); sub.textContent = d.sub; sub.style.marginTop = "40px"; sub.style.fontSize = "36px"; }
  copy.style.top = `${Math.round(SAFE.y0 + (SAFE.y1 - SAFE.y0 - copy.offsetHeight) / 2 - 30)}px`;
  cue(i, 1.5, "chime", 0.6);
  return { el: s, chip: false, hold: true, render(t) {
    if (pic) drawPath(pic.p, t, 0.05, 0.9);
    appear(brand, t, 0.1, { dur: 0.9, dy: 22, scale: 0.94 });
    const end = reveal(head, t, 0.4, { stagger: 0.065, dur: 0.9, dy: 46 });
    appear(url, t, end + 0.2, { dur: 0.9, dy: 18, scale: 0.9 });
    if (sub) appear(sub, t, end + 0.6, { dur: 0.8, dy: 12 });
  } };
}

const BUILDERS = { hook: hookScene, title: titleScene, text: textScene, diagram: diagramScene, list: listScene, compare: compareScene,
  stat: statScene, image: mediaScene, video: mediaScene, footage: mediaScene, cta: ctaScene, visual: visualScene };

// ── the loop ─────────────────────────────────────────────────────────────────────────────────────
const pending = [];
let scenes = [];
function renderAt(t) {
  pending.length = 0;
  const glow = $(".bg-glow");
  glow.style.transform = `translate(${(Math.sin(t * 0.33) * 140).toFixed(1)}px, ${(Math.cos(t * 0.27) * 220 - 120).toFixed(1)}px)`;
  $(".bg-grid").style.transform = `translate(${((t * 8) % 34).toFixed(2)}px, ${((t * 4) % 34).toFixed(2)}px)`;
  let chipOn = 0;
  scenes.forEach((sc, k) => {
    const d = STORY.scenes[k];
    const last = k === scenes.length - 1;
    const on = t >= d.start && (t < d.start + d.duration || last);
    sc.el.style.display = on ? "block" : "none";
    if (!on) return;
    const lt = t - d.start;
    sc.render(lt);
    const out = last ? 0 : ease.inCubic(prog(lt, d.duration - EXIT, d.duration));
    sc.el.style.opacity = (1 - out).toFixed(3);
    sc.el.style.transform = `translateY(${(-30 * out).toFixed(2)}px)`;
    sc.el.style.filter = out > 0.01 ? `blur(${(out * 6).toFixed(2)}px)` : "none";
    if (sc.chip !== false && k > 0) chipOn = ease.outQuart(prog(lt, 0, 0.6)) * (1 - out);
  });
  const chip = $(".brand-chip");
  chip.style.opacity = chipOn.toFixed(3);
  return Promise.all(pending);
}

window.ready = (async () => {
  document.documentElement.style.setProperty("--accent", STORY.theme.accent || "oklch(0.73 0.148 292)");
  if (STORY.theme.accentText) document.documentElement.style.setProperty("--accent-text", STORY.theme.accentText);
  $(".brand-chip img").src = assetUrl(STORY.theme.logo);
  $(".brand-chip span").textContent = STORY.theme.name;
  await document.fonts.ready;
  await Promise.all(['700 112px "Bricolage Grotesque"', '800 240px "Bricolage Grotesque"', '450 42px "Inter"', '550 46px "Inter"',
    '600 34px "Inter"', '700 52px "Inter"', '500 30px "JetBrains Mono"', '700 46px "Caveat"'].map((f) => document.fonts.load(f)));
  scenes = STORY.scenes.map((d, i) => {
    const sc = BUILDERS[d.type](d, i);
    sc.el.style.display = "block"; // measured while built
    return sc;
  });
  scenes.forEach((sc) => (sc.el.style.display = "none"));
  await Promise.all($$("img").map((im) => (im.complete ? null : im.decode().catch(() => {}))));
  // Sounds: scene changes, plus whatever the scenes asked for, in absolute time and inside their scene.
  STORY.scenes.forEach((d, i) => { if (i > 0) cue(i, -0.06, "swoosh", 0.8); });
  const sounds = cues.map((c) => {
    const d = STORY.scenes[c.scene];
    return { t: Math.round((d.start + Math.max(-0.2, Math.min(c.t, d.duration))) * 1000) / 1000, kind: c.kind, gain: c.gain };
  }).filter((c) => c.t >= 0 && c.t < STORY.duration).sort((a, b) => a.t - b.t);
  return { issues, facts, cues: sounds, duration: STORY.duration };
})();
window.renderAt = renderAt;
