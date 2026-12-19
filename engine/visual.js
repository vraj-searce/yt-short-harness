// Visual scenes: one stage that changes step by step under a short caption, so the picture explains and the
// words only name what you're seeing. Seven stages:
//   flow      parts of a system as icon cards, requests moving between them as packets
//   ring      a hash ring: servers and keys on a circle, each key owned by the next server clockwise
//   cells     a row or grid of keys, slots or bits, coloured by owner (key mod N is computed, not typed)
//   bars      amounts to compare, animated (linear or log scale)
//   sequence  actors and the messages between them, in order
//   bucket    a token bucket in front of a service: requests take tokens or are rejected (rate limiting)
//   queue     producers push work into a bounded queue, workers take it from the front
// src/storyboard.mjs times every step and action (step.start/end, action.at/dur), so a frame is still a pure
// function of t. Loaded before engine.js; it uses engine.js's helpers only when a scene is built.
"use strict";

const GROUPS = 6;
const gcol = (g) => (g === null || g === undefined ? "var(--ink-4)" : `var(--g${((g % GROUPS) + GROUPS) % GROUPS})`);
const TONE = { good: "var(--accent)", bad: "var(--pen)", neutral: "var(--ink-4)" };
const TONE_TEXT = { good: "var(--accent-text)", bad: "var(--pen)", neutral: "var(--ink-2)" };
const PACKET = { ink: "var(--ink)", accent: "var(--accent)", pen: "var(--pen)" };
const mix = (a, b, p) => (p <= 0.001 ? a : p >= 0.999 ? b : `color-mix(in oklch, ${b} ${(p * 100).toFixed(1)}%, ${a})`);
const tint = (c, pct) => `color-mix(in oklch, ${c} ${pct}%, var(--bg))`;
const autoTone = (moved, total) => (moved / total >= 0.5 ? "bad" : moved / total <= 0.34 ? "good" : "neutral");
const angDist = (a, b) => { const x = Math.abs(a - b) % 360; return Math.min(x, 360 - x); };
const scaleAbout = (x, y, sx, sy = sx) =>
  `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(${(-x).toFixed(1)} ${(-y).toFixed(1)})`;
const packetCount = (a) => Math.max(1, Math.min(8, Math.round(a.n || (a.spread && a.spread.length) || 1)));
const union = (boxes) => [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];

/** A value that changes at set times. at(t): the value before the change, after it, and how far it has got (0–1). */
function track(v0) {
  const ks = [{ t: -NEVER, v: v0, d: 0 }];
  const self = {
    set(t, v, d = 0.45) { ks.push({ t, v, d }); ks.sort((a, b) => a.t - b.t); return self; },
    /** Head for v from wherever it is at t, even mid-move (eased with e), dropping any plans after t. */
    move(t, v, d = 0.45, e = ease.inOutCubic) {
      const from = self.num(t, e);
      while (ks.length > 1 && ks[ks.length - 1].t > t) ks.pop();
      ks.push({ t, v, d, from });
      return self;
    },
    at(t) {
      let k = 0;
      while (k + 1 < ks.length && ks[k + 1].t <= t) k++;
      return { from: k ? ks[k].from ?? ks[k - 1].v : ks[0].v, to: ks[k].v, p: k ? clamp((t - ks[k].t) / Math.max(1e-3, ks[k].d)) : 1, since: ks[k].t };
    },
    num(t, e = ease.inOutCubic) { const { from, to, p } = self.at(t); return lerp(from ?? 0, to ?? 0, e(p)); },
    value(t) { return self.at(t).to; },
    first() { return ks.length > 1 ? ks[1].t : NEVER; },
  };
  return self;
}

/** An SVG icon (ICONS, 64×64) centred at x, y and `size` px wide. */
function icon(parent, name, x, y, size) {
  const g = svg("g", { transform: `translate(${(x - size / 2).toFixed(1)} ${(y - size / 2).toFixed(1)}) scale(${(size / 64).toFixed(4)})` }, parent);
  const p = svg("path", { d: ICONS[name] || ICONS.server, pathLength: 1, class: "ic" }, g);
  return { g, p };
}

/** A pill (rounded label) centred at x, y; returns its group and width. */
function pill(parent, text, x, y, { cls = "ro-text", h = 66, padX = 32, stroke = "var(--ink-4)", fill = "oklch(1 0 0 / 0.05)", color = "var(--ink-2)" } = {}) {
  const g = svg("g", {}, parent);
  const rect = svg("rect", {}, g);
  const tx = svg("text", { x, y: y + 1, class: cls }, g);
  tx.textContent = text;
  tx.style.fill = color;
  const w = tx.getComputedTextLength() + padX * 2;
  Object.entries({ x: x - w / 2, y: y - h / 2, width: w, height: h, rx: h / 2 }).forEach(([k, v]) => rect.setAttribute(k, v.toFixed ? v.toFixed(1) : v));
  rect.style.fill = fill;
  rect.style.stroke = stroke;
  rect.style.strokeWidth = "2";
  return { g, w, h, box: [x - w / 2, y - h / 2, x + w / 2, y + h / 2] };
}

// ── the scene ────────────────────────────────────────────────────────────────────────────────────
function visualScene(d, i) {
  const s = sceneRoot();
  const copy = el("div", "copy", s);
  copy.style.top = `${SAFE.y0 + 40}px`;
  let label = null, head = null;
  if (d.label) label = el("div", "label", copy, `<span class="label-text">${esc(d.label)}</span>`);
  if (d.headline) {
    head = words(copy, d.headline, "display md");
    if (label) head.style.marginTop = "28px";
    fit(head, 250, 48, `scene ${i} headline`);
  }
  const capTop = SAFE.y1 - 164;
  const top = copy.offsetHeight ? SAFE.y0 + 40 + copy.offsetHeight + 38 : SAFE.y0 + 24;
  const H = Math.round(capTop - 28 - top);
  const sv = svg("svg", { class: "stage", viewBox: `0 0 960 ${H}`, width: 960, height: H });
  sv.style.top = `${top}px`;
  s.append(sv);

  const steps = d.steps || [];
  const acts = steps.flatMap((st) => st.do || []);
  const stepOf = (a) => steps.find((st) => (st.do || []).includes(a));
  const ctx = {
    d, i, H, sv, acts, steps,
    layer: svg("g", {}, sv),
    readouts: [],
    issue: (m) => issues.push(`scene ${i} (${d.stage}): ${m}`),
    /** Record what the stage computed after action a (who owns what, how many moved), for checking captions. */
    fact: (a, text) => facts.push({ scene: i, step: steps.indexOf(stepOf(a)) + 1, text }),
    /** When something that belongs to action a's step should leave: the end of that step (never, for the last). */
    until: (a) => { const st = stepOf(a); return !st || st === steps[steps.length - 1] ? NEVER : st.end - 0.3; },
  };
  const stage = STAGE_BUILDERS[d.stage](ctx);

  // Marks, notes and readouts work the same on every stage.
  const extras = [];
  steps.forEach((st, k) => (st.do || []).forEach((a, j) => {
    if (a.type === "note" || a.type === "mark") {
      const box = stage.boxOf(a);
      if (!box) return ctx.issue(`${a.type} in step ${k + 1}: its target isn't on the stage`);
      const m = { type: a.type === "note" ? "note" : a.mark || "circle", text: a.text, color: a.color };
      if (stage.checkBeside) m.beside = true;
      const draw = addMark(stage.markLayer || ctx.layer, m, box, `${i}-${k}-${j}`, stage.avoid());
      const until = a.keep ? NEVER : ctx.until(a);
      extras.push((t) => draw(t, a.at, until)); // also before a.at: that's what keeps it hidden until then
      const kind = a.type === "note" ? "pen" : m.type === "check" ? "chime" : m.type === "cross" ? "buzz" : m.type === "glow" ? "pop" : "pen";
      cue(i, a.at + 0.05, kind, kind === "pen" ? 0.55 : 0.7);
    } else if (a.type === "readout") {
      ctx.readouts.push({ t: a.at, text: a.text, tone: a.tone || "neutral", until: ctx.until(a) });
    }
  }));
  // One example followed through the scene: a key or cell circled and named, so the viewer can track it.
  if (d.follow && d.follow.label) {
    const f = stage.followAt ? stage.followAt(d.follow) : null;
    if (!f) ctx.issue("follow: its key or cell isn't on the stage");
    else {
      const at = d.intro[1] + 0.05;
      const draw = addMark(stage.markLayer || ctx.layer, { type: "circle", color: "accent" }, f.box, `${i}-follow`);
      const tagLayer = svg("g", {}, sv);
      let leader = null;
      if (f.from) {
        const [x0, y0] = f.from, [x1, y1] = f.tag, L = Math.hypot(x1 - x0, y1 - y0) || 1;
        leader = svg("path", { d: `M${(x0 + ((x1 - x0) * 30) / L).toFixed(1)} ${(y0 + ((y1 - y0) * 30) / L).toFixed(1)} L${(x1 - ((x1 - x0) * 26) / L).toFixed(1)} ${(y1 - ((y1 - y0) * 26) / L).toFixed(1)}`, pathLength: 1, class: "follow-leader" }, tagLayer);
      }
      const tag = pill(tagLayer, d.follow.label, f.tag[0], f.tag[1], { cls: "follow-tag", h: 46, padX: 18, stroke: "var(--accent)", fill: "var(--accent)", color: "oklch(0.2 0.05 292)" });
      extras.push((t) => {
        draw(t, at, NEVER);
        if (leader) drawPath(leader, t, at + 0.2, at + 0.5);
        const p = ease.outBack(prog(t, at + 0.3, at + 0.7));
        tag.g.style.opacity = Math.min(1, prog(t, at + 0.3, at + 0.45)).toFixed(3);
        tag.g.setAttribute("transform", scaleAbout(f.tag[0], f.tag[1], clamp(p, 0, 1.2) * 0.4 + 0.6 * Math.min(1, p)));
      });
      cue(i, at + 0.05, "pen", 0.5);
    }
  }
  // A question for the viewer: a "?" holds the stage while they guess, until the answer starts to play.
  // It sits on the part the question is about (askAt, or what the step changes) when the stage can say where.
  const askOn = (st) => {
    const acts = st.do || [];
    if (st.askAt) return { node: st.askAt };
    if (d.stage === "queue") return acts.some((a) => a.type === "push" || a.type === "work") ? { node: "queue" } : null;
    const on = acts.find((a) => a.type === "state" && a.node) || acts.find((a) => ["mark", "count", "meter"].includes(a.type) && a.node);
    if (on) return { node: on.node };
    const sends = acts.filter((a) => a.type === "send");
    return sends.length ? { node: sends[sends.length - 1].to } : null;
  };
  steps.forEach((st, k) => {
    if (!st.askVoice) return;
    const t0 = st.askVoice.at + 0.15, until = st.act + 0.05;
    const target = askOn(st), box = target && stage.boxOf(target);
    cue(i, t0, "ask", 0.7);
    if (!box) return ctx.readouts.push({ t: t0, ask: true, tone: "ask", until });
    const cx = box[2] - 4, cy = box[1] + 2;
    const g = svg("g", {}, stage.markLayer || ctx.layer);
    svg("circle", { cx, cy, r: 36, class: "ask-badge" }, g);
    const q = svg("text", { x: cx, y: cy + 2, class: "ask-badge-text" }, g);
    q.textContent = "?";
    extras.push((t) => {
      const o = Math.min(1, prog(t, t0, t0 + 0.2)) * (1 - ease.inOutSine(prog(t, until, until + 0.3)));
      g.style.display = o > 0.002 ? "" : "none";
      g.style.opacity = o.toFixed(3);
      const pin = ease.outBack(prog(t, t0, t0 + 0.5));
      g.setAttribute("transform", scaleAbout(cx, cy, lerp(0.5, 1, clamp(pin, 0, 1.2)) * (1 + 0.06 * Math.sin((t - t0) * 6.5))));
    });
  });
  const readouts = readoutLayer(ctx, stage.readoutAnchor);

  // Captions: with narration, the spoken words as they're said; without, the step's caption.
  const subTop = capTop - 4;
  const introSubs = d.voice ? subtitles(s, d.voice, subTop) : null;
  const caps = steps.map((st, k) => {
    if (st.voice || st.askVoice) return { ask: st.askVoice ? subtitles(s, st.askVoice, subTop, { whole: true }) : null, say: st.voice ? subtitles(s, st.voice, subTop) : null };
    const c = words(s, st.caption || st.say || "", "vis-caption"); // no voice (narration off): show what would be said
    c.style.top = `${capTop}px`;
    fit(c, 118, 34, `scene ${i} step ${k + 1} caption`);
    return { el: c };
  });
  let dots = null;
  if (steps.length > 1) {
    dots = el("div", "vis-dots", s);
    dots.style.top = `${capTop + 138}px`;
    steps.forEach(() => el("span", "", dots));
  }

  return { el: s, render(t) {
    if (label) appear(label, t, 0.05, { dur: 0.7, dy: 0 });
    if (head) reveal(head, t, 0.15, { stagger: 0.055, dur: 0.8, dy: 36 });
    stage.render(t);
    extras.forEach((f) => f(t));
    readouts(t);
    if (introSubs) introSubs(t, steps.length ? steps[0].start : NEVER);
    caps.forEach((cap, k) => {
      const st = steps[k], last = k === steps.length - 1;
      if (!cap.el) {
        if (cap.ask) cap.ask(t, st.act);
        if (cap.say) cap.say(t, last ? NEVER : st.end - 0.15);
        return;
      }
      const c = cap.el;
      const on = t >= st.start - 0.01 && (last || t < st.end);
      c.style.display = on ? "block" : "none";
      if (!on) return;
      reveal(c, t, st.start + 0.05, { stagger: 0.035, dur: 0.6, dy: 18, blur: 5 });
      c.style.opacity = last ? "1" : (1 - ease.inCubic(prog(t, st.end - 0.28, st.end))).toFixed(3);
    });
    if (dots) {
      dots.style.opacity = ease.outQuart(prog(t, steps[0].start, steps[0].start + 0.5)).toFixed(3);
      [...dots.children].forEach((dot, k) => {
        const st = steps[k];
        const active = t >= st.start && (k === steps.length - 1 || t < st.end);
        dot.style.background = active ? "var(--accent)" : "var(--ink-4)";
        dot.style.opacity = active || t >= st.end ? "1" : "0.4";
        dot.style.transform = `scale(${active ? 1.25 : 1})`;
      });
    }
  } };
}

/** Scale a text element's font down until its widest line fits maxW. */
function shrinkToFit(lines, base, maxW, el = lines[0]) {
  if (!maxW) return;
  const widest = Math.max(...lines.map((l) => l.getComputedTextLength()));
  if (widest > maxW) el.style.fontSize = `${Math.floor((base * maxW) / widest)}px`;
}

/** Readouts: a pill (most stages) or a big number in the middle of the ring. One at a time, cross-fading. */
function readoutLayer(ctx, anchor) {
  const layer = svg("g", {}, ctx.sv);
  const items = ctx.readouts.sort((a, b) => a.t - b.t).map((r) => {
    let g;
    const tone = r.tone || "neutral";
    if (!r.ask) cue(ctx.i, r.t, tone === "good" ? "chime" : tone === "bad" ? "buzz" : "tick", tone === "neutral" ? 0.5 : 0.75);
    if (r.ask) {
      g = svg("g", {}, layer);
      const q = svg("text", { x: anchor.x, y: anchor.y + (anchor.mode === "center" ? 34 : 30), class: "ro-ask" }, g);
      q.textContent = "?";
    } else if (anchor.mode === "center") {
      g = svg("g", {}, layer);
      if (r.big) {
        const big = svg("text", { x: anchor.x, y: anchor.y + 20, class: "ro-big" }, g);
        big.textContent = r.big;
        big.style.fill = TONE_TEXT[tone];
        shrinkToFit([big], 100, anchor.maxW);
        const sub = svg("text", { x: anchor.x, y: anchor.y + 70, class: "ro-sub" }, g);
        sub.textContent = r.sub || "";
      } else {
        const tx = svg("text", { x: anchor.x, y: anchor.y + 14, class: "ro-mid" }, g);
        tx.style.fill = TONE_TEXT[tone];
        tx.textContent = r.text;
        // inside the ring: two lines if one is wider than the space between the keys, then smaller if need be
        const words = String(r.text).split(/\s+/);
        if (anchor.maxW && words.length > 1 && tx.getComputedTextLength() > anchor.maxW) {
          let cut = 1;
          for (let k = 1; k < words.length; k++) {
            const gap = (j) => Math.abs(words.slice(0, j).join(" ").length - words.slice(j).join(" ").length);
            if (gap(k) < gap(cut)) cut = k;
          }
          tx.textContent = "";
          [words.slice(0, cut), words.slice(cut)].forEach((w, j) => {
            const ts = svg("tspan", { x: anchor.x, dy: j ? "1.05em" : "-0.52em" }, tx);
            ts.textContent = w.join(" ");
          });
        }
        shrinkToFit(tx.children.length ? [...tx.children] : [tx], 44, anchor.maxW, tx);
      }
    } else {
      g = pill(layer, r.text, anchor.x, anchor.y, { stroke: TONE[tone], fill: tone === "neutral" ? "oklch(1 0 0 / 0.05)" : tint(TONE[tone], 16), color: TONE_TEXT[tone] }).g;
    }
    return { g, t: r.t, until: r.until ?? NEVER, ask: r.ask };
  });
  return (t) => items.forEach((it, k) => {
    const next = items[k + 1];
    const end = Math.min(it.until, next ? next.t : NEVER);
    const pin = ease.outBack(prog(t, it.t, it.t + 0.5));
    const out = ease.inOutSine(prog(t, end, end + 0.3));
    const o = Math.min(1, prog(t, it.t, it.t + 0.25)) * (1 - out);
    it.g.style.display = o > 0.002 ? "" : "none";
    it.g.style.opacity = o.toFixed(3);
    const beat = it.ask ? 1 + 0.06 * Math.sin((t - it.t) * 6.5) : 1; // a "?" breathes while you think
    it.g.setAttribute("transform", scaleAbout(anchor.x, anchor.y, lerp(0.8, 1, clamp(pin, 0, 1.2)) * beat));
  });
}

// ── flow: parts of a system, requests moving between them ────────────────────────────────────────
const NODE_STATE = {
  ok: { stroke: "var(--ink-3)", fill: "oklch(0.21 0.01 278)", glow: 0 },
  new: { stroke: "var(--accent)", fill: "oklch(0.26 0.06 292)", glow: 0.55 },
  hot: { stroke: "var(--pen)", fill: "oklch(0.25 0.05 32)", glow: 0.7 },
  down: { stroke: "var(--ink-4)", fill: "oklch(0.18 0.006 278)", glow: 0 },
};

function flowStage(ctx) {
  const { d, H, acts } = ctx;
  const nodes = (d.nodes || []).map((n, k) => ({ ...n, k, arrivals: [] }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const placed = nodes.some((n) => n.col !== undefined || n.row !== undefined);
  nodes.forEach((n, k) => {
    if (n.col === undefined) n.col = placed ? 0 : nodes.length <= 3 ? k : k % 3;
    if (n.row === undefined) n.row = placed ? 0 : nodes.length <= 3 ? 0 : Math.floor(k / 3);
  });
  // Rows and columns with no node in them are dropped, so the picture is centred and drawn as big as it can be.
  for (const key of ["col", "row"]) {
    const used = [...new Set(nodes.map((n) => n[key]))].sort((x, y) => x - y);
    nodes.forEach((n) => (n[key] = used.indexOf(n[key])));
  }
  const cols = Math.max(...nodes.map((n) => n.col)) + 1, rows = Math.max(...nodes.map((n) => n.row)) + 1;
  const meters = acts.some((a) => a.type === "meter");
  const topPad = acts.some((a) => a.type === "readout") || ctx.steps.some((st) => st.ask) ? 104 : 14;
  const tileH = meters ? 200 : 184;
  const maxW = cols >= 3 ? 252 : 300;
  const probe = svg("text", { class: "fl-label" }, ctx.layer);
  for (const n of nodes) {
    probe.textContent = n.label;
    const tw = probe.getComputedTextLength();
    n.w = clamp(tw + 58, 172, maxW);
    n.fs = tw + 58 > maxW ? Math.max(22, Math.floor((30 * (maxW - 58)) / tw)) : 30;
  }
  probe.remove();
  const sx = cols > 1 ? Math.min(cols >= 3 ? 296 : 340, (944 - maxW) / (cols - 1)) : 0;
  const availH = H - topPad - 16;
  const sy = rows > 1 ? Math.min(320, Math.max(tileH + 92, (availH - tileH) / (rows - 1))) : 0;
  const contentH = (rows - 1) * sy + tileH;
  const contentW = (cols - 1) * sx + Math.max(...nodes.map((n) => n.w));
  // Few nodes are drawn bigger, up to 1.38×, so the picture fills the stage instead of floating in it.
  const k = Math.min(1.38, availH / contentH, 930 / contentW);
  if (k < 0.78) ctx.issue(`the flow is scaled to ${Math.round(k * 100)}%; fewer rows would read better`);
  const g = svg("g", { transform: `translate(${(480 * (1 - k)).toFixed(1)} ${(topPad + (availH - contentH * k) / 2).toFixed(1)}) scale(${k.toFixed(4)})` }, ctx.layer);
  const gEdges = svg("g", {}, g), gNodes = svg("g", {}, g), gPackets = svg("g", {}, g);
  for (const n of nodes) {
    n.cx = 480 + (n.col - (cols - 1) / 2) * sx;
    n.y = n.row * sy;
    n.cy = n.y + tileH / 2;
    n.box = [n.cx - n.w / 2, n.y, n.cx + n.w / 2, n.y + tileH];
  }

  // When each node shows up: the visible ones during the intro, hidden ones when a step shows them.
  const [i0, i1] = d.intro;
  const visible = nodes.filter((n) => !n.hidden);
  const stagger = visible.length > 1 ? Math.min(0.3, Math.max(0.12, (i1 - i0 - 0.6) / (visible.length - 1))) : 0;
  visible.forEach((n, j) => (n.appear = i0 + j * stagger));
  acts.filter((a) => a.type === "show").forEach((a) => { const n = byId.get(a.node); if (n) n.appear = a.at; });
  nodes.forEach((n) => { if (n.appear === undefined) n.appear = NEVER; });

  // What happens to each node.
  for (const n of nodes) {
    n.state = track(n.state || "ok");
    n.meter = track(null);
    n.count = track(null);
  }
  for (const a of acts) {
    const n = byId.get(a.node);
    if (!n) continue;
    if (a.type === "state") { n.state.set(a.at, a.state || "ok", 0.5); const k = { down: "down", hot: "warn", new: "pop" }[a.state]; if (k) cue(ctx.i, a.at, k, 0.8); }
    if (a.type === "meter") { n.meter.set(a.at, clamp(Number(a.value) || 0), 0.75); cue(ctx.i, a.at, "rise", 0.45); }
    if (a.type === "count") { n.count.set(a.at, String(a.text ?? a.value ?? ""), 0.35); cue(ctx.i, a.at, "tick", 0.55); }
    if (a.type === "show") cue(ctx.i, a.at, "pop", 0.75);
  }

  // Nodes: a card with an icon and a label; meter and counter badge on demand.
  for (const n of nodes) {
    const [x0, y0, x1, y1] = n.box;
    n.g = svg("g", {}, gNodes);
    n.glow = svg("rect", { x: x0 - 6, y: y0 - 6, width: x1 - x0 + 12, height: y1 - y0 + 12, rx: 34, class: "fl-glow" }, n.g);
    n.body = svg("g", {}, n.g);
    n.bg = svg("rect", { x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 30 }, n.body);
    n.outline = svg("path", { d: sketchRect(x0, y0, x1 - x0, y1 - y0, `fl${ctx.i}${n.id}`), pathLength: 1, class: "fl-outline" }, n.body);
    n.ic = icon(n.body, n.icon || guessIcon(n.label), n.cx, y0 + tileH * 0.36, 70);
    n.text = svg("text", { x: n.cx, y: y0 + tileH * 0.76, class: "fl-label" }, n.body);
    n.text.textContent = n.label;
    n.text.style.fontSize = `${n.fs}px`;
    if (meters) {
      n.meterTrack = svg("rect", { x: n.cx - 62, y: y1 - 28, width: 124, height: 10, rx: 5, class: "fl-meter-track" }, n.body);
      n.meterFill = svg("rect", { x: n.cx - 62, y: y1 - 28, width: 0, height: 10, rx: 5 }, n.body);
    }
    n.cross = svg("path", { d: crossPath(x0 + 26, y0 + 22, x1 - 26, y1 - 22), pathLength: 1, class: "pen-stroke" }, n.g);
    n.cross.style.stroke = "var(--pen)";
    n.badge = svg("g", {}, n.g);
    svg("circle", { cx: x1 - 8, cy: y0 + 8, r: 28, class: "fl-badge" }, n.badge);
    n.badgeText = svg("text", { x: x1 - 8, y: y0 + 9, class: "fl-badge-text" }, n.badge);
  }

  // Edges: a hand-drawn line between card borders; packets ride an invisible copy of it.
  const exitPoint = (n, tx, ty) => {
    const dx = tx - n.cx, dy = ty - n.cy, hw = n.w / 2 + 14, hh = tileH / 2 + 14;
    const f = Math.min(dx ? hw / Math.abs(dx) : 1e9, dy ? hh / Math.abs(dy) : 1e9);
    return [n.cx + dx * f, n.cy + dy * f];
  };
  const cutOf = (e) => acts.find((a) => a.type === "cut" && ((a.from === e.from && a.to === e.to) || (a.from === e.to && a.to === e.from)));
  const edges = (d.edges || []).map((e) => {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) { ctx.issue(`edge ${e.from}→${e.to} names a missing node`); return null; }
    const [x0, y0] = exitPoint(a, b.cx, b.cy), [x1, y1] = exitPoint(b, a.cx, a.cy);
    const r = rng(`${ctx.i}${e.from}>${e.to}`), bend = (r() - 0.5) * 16;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    const qx = (x0 + x1) / 2 + nx * bend, qy = (y0 + y1) / 2 + ny * bend;
    const dPath = `M${x0.toFixed(1)} ${y0.toFixed(1)} Q${qx.toFixed(1)} ${qy.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    const line = svg("path", { d: dPath, pathLength: 1, class: "fl-edge" }, gEdges);
    const guide = svg("path", { d: dPath, fill: "none", stroke: "none" }, gEdges);
    const mid = [(x0 + x1) / 2 + nx * bend * 0.5, (y0 + y1) / 2 + ny * bend * 0.5];
    let lab = null;
    if (e.label) {
      const horizontal = Math.abs(x1 - x0) > Math.abs(y1 - y0);
      lab = svg("text", { x: mid[0] + (horizontal ? 0 : 18), y: mid[1] + (horizontal ? -18 : 10), class: "fl-edge-label", "text-anchor": horizontal ? "middle" : "start" }, gEdges);
      lab.textContent = e.label;
    }
    const cut = cutOf(e);
    if (cut) cue(ctx.i, cut.at, "snip", 0.8);
    let cutMark = null;
    if (cut) { cutMark = svg("path", { d: crossPath(mid[0] - 26, mid[1] - 26, mid[0] + 26, mid[1] + 26), pathLength: 1, class: "pen-stroke" }, gEdges); cutMark.style.stroke = "var(--pen)"; }
    return { e, a, b, line, guide, L: guide.getTotalLength(), lab, mid, appear: Math.max(a.appear, b.appear) + 0.3, cutAt: cut ? cut.at : NEVER, cutMark };
  }).filter(Boolean);
  const edgeFor = (from, to) => {
    for (const E of edges) {
      if (E.e.from === from && E.e.to === to) return [E, false];
      if (E.e.from === to && E.e.to === from) return [E, true];
    }
    return [null, false];
  };

  // Packets: one flight per packet per hop; a packet into a down node or across a cut link stops short and pops.
  const flights = [];
  const addFlight = (from, to, t0, t1, color, wait = null) => {
    const [E, rev] = edgeFor(from, to);
    if (!E) return ctx.issue(`send ${from}→${to}: there's no edge between them`);
    const target = byId.get(to);
    if (t0 < E.appear + 0.2) { t1 += E.appear + 0.2 - t0; t0 = E.appear + 0.2; } // the link must be there first
    const stop = E.cutAt <= t0 + 0.2 ? 0.5 : target.state.value(t1) === "down" ? 0.78 : 1;
    const gp = svg("g", {}, gPackets);
    const parts = [svg("circle", { r: 5 }, gp), svg("circle", { r: 7.5 }, gp), svg("circle", { r: 11.5 }, gp)];
    parts.forEach((c) => (c.style.fill = color));
    gp.style.filter = `drop-shadow(0 0 9px ${color})`;
    let w = null;
    if (wait) {
      // stacked across the link at the sender's end, in order, until the packet leaves
      const p0 = E.guide.getPointAtLength(rev ? E.L : 0), p1 = E.guide.getPointAtLength(rev ? E.L - 20 : 20);
      const L = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1, nx = -(p1.y - p0.y) / L, ny = (p1.x - p0.x) / L;
      const off = (wait.j - (wait.n - 1) / 2) * 26;
      w = { t: wait.t, x: p0.x + nx * off, y: p0.y + ny * off };
    }
    flights.push({ E, rev, t0, t1: t0 + (t1 - t0) * stop, stop, gp, parts, color, wait: w });
    cue(ctx.i, t0, "tick", 0.3);
    if (stop === 1) target.arrivals.push(t1);
    else cue(ctx.i, t0 + (t1 - t0) * stop, "thud", 0.8);
    return stop;
  };
  for (const a of acts.filter((x) => x.type === "send")) {
    const targets = a.spread && a.spread.length ? a.spread : [a.to];
    const color = PACKET[a.color || "ink"] || PACKET.ink;
    const st = ctx.steps.find((x) => (x.do || []).includes(a));
    const asked = st && st.askVoice && (st.do || []).find((x) => x.type === "send") === a ? st.askVoice.at + 0.2 : null;
    const n = packetCount(a);
    for (let j = 0; j < n; j++) {
      const to = targets[j % targets.length], t0 = a.at + j * 0.14, t1 = t0 + 0.62;
      const wait = asked !== null ? { t: asked + j * 0.09, j, n } : null;
      // a reply only comes back if the request got there
      if (addFlight(a.from, to, t0, t1, color, wait) === 1 && a.back) addFlight(to, a.from, t1 + 0.1, t1 + 0.72, color);
    }
  }

  const avoidBoxes = [
    ...nodes.map((n) => [n.box[0], n.box[1] - 30, n.box[2] + 10, n.box[3]]),
    ...edges.flatMap((E) => [0.2, 0.35, 0.5, 0.65, 0.8].map((u) => { const p = E.guide.getPointAtLength(E.L * u); return [p.x - 14, p.y - 14, p.x + 14, p.y + 14]; })),
  ];
  const find = (id) => byId.get(id) || nodes.find((n) => n.label === id);

  // Focus: while a step plays, the parts it doesn't touch step back, so the eye goes to the ones it does.
  const lastStep = ctx.steps[ctx.steps.length - 1];
  const focus = ctx.steps.map((st) => {
    const ids = new Set();
    for (const a of st.do || []) [a.from, a.to, a.node, ...(a.spread || [])].forEach((x) => { if (x && byId.has(x)) ids.add(x); });
    return { st, ids };
  }).filter((f) => f.ids.size && f.ids.size < nodes.filter((n) => !n.hidden).length);
  const dimOf = (t, id) => {
    for (const f of focus) {
      if (f.ids.has(id)) continue;
      const a0 = f.st.start + 0.1, out = f.st === lastStep ? 0 : ease.inOutSine(prog(t, f.st.end - 0.5, f.st.end - 0.15));
      const v = ease.inOutSine(prog(t, a0, a0 + 0.4)) * (1 - out);
      if (v > 0) return v;
    }
    return 0;
  };

  return {
    markLayer: g,
    readoutAnchor: { mode: "pill", x: 480, y: 46 },
    avoid: () => avoidBoxes,
    boxOf: (a) => { const n = find(a.node); return n ? n.box : null; },
    render(t) {
      for (const E of edges) {
        drawPath(E.line, t, E.appear, E.appear + 0.5);
        const cut = ease.inOutSine(prog(t, E.cutAt, E.cutAt + 0.4));
        if (cut > 0) { E.line.style.strokeDasharray = "0.022 0.02"; E.line.style.strokeDashoffset = "0"; }
        E.line.style.stroke = mix("var(--ink-4)", "var(--pen)", cut);
        if (E.cutMark) drawPath(E.cutMark, t, E.cutAt, E.cutAt + 0.45);
        const dimE = Math.max(dimOf(t, E.e.from), dimOf(t, E.e.to));
        if (dimE > 0) E.line.style.opacity = (Number(E.line.style.opacity) * (1 - 0.6 * dimE)).toFixed(3);
        if (E.lab) E.lab.style.opacity = (ease.outQuart(prog(t, E.appear + 0.3, E.appear + 0.7)) * (1 - 0.6 * dimE)).toFixed(3);
      }
      for (const n of nodes) {
        const a0 = n.appear;
        if (t < a0) { n.g.style.display = "none"; continue; }
        n.g.style.display = "";
        drawPath(n.outline, t, a0, a0 + 0.6);
        n.bg.style.opacity = ease.outQuart(prog(t, a0, a0 + 0.35)).toFixed(3);
        drawPath(n.ic.p, t, a0 + 0.1, a0 + 0.85);
        n.text.style.opacity = ease.outQuart(prog(t, a0 + 0.3, a0 + 0.7)).toFixed(3);
        const st = n.state.at(t), A = NODE_STATE[st.from] || NODE_STATE.ok, B = NODE_STATE[st.to] || NODE_STATE.ok, p = ease.inOutSine(st.p);
        n.outline.style.stroke = mix(A.stroke, B.stroke, p);
        n.bg.style.fill = mix(A.fill, B.fill, p);
        const pulse = st.to === "hot" ? 0.72 + 0.28 * Math.sin(t * 7.5) : 1;
        n.glow.style.fill = B.stroke;
        n.glow.style.opacity = (lerp(A.glow, B.glow, p) * pulse * ease.outQuart(prog(t, a0, a0 + 0.5))).toFixed(3);
        const down = (st.from === "down" ? 1 - p : 0) + (st.to === "down" ? p : 0);
        n.body.style.opacity = (1 - 0.55 * down).toFixed(3);
        if (st.to === "down") drawPath(n.cross, t, st.since, st.since + 0.45);
        else n.cross.style.opacity = st.from === "down" ? (1 - p).toFixed(3) : "0";
        if (n.meterFill) {
          const on = ease.outQuart(prog(t, n.meter.first(), n.meter.first() + 0.4));
          const v = n.meter.num(t);
          n.meterTrack.style.opacity = on.toFixed(3);
          n.meterFill.style.opacity = on.toFixed(3);
          n.meterFill.setAttribute("width", (124 * v).toFixed(1));
          n.meterFill.style.fill = mix("var(--accent)", "var(--pen)", clamp((v - 0.6) / 0.25));
        }
        const c = n.count.at(t);
        if (c.to === null || c.to === "") n.badge.style.display = "none";
        else {
          n.badge.style.display = "";
          n.badgeText.textContent = c.to;
          const pop = 1 + 0.35 * (1 - ease.outQuart(prog(t, c.since, c.since + 0.4)));
          n.badge.setAttribute("transform", scaleAbout(n.box[2] - 8, n.box[1] + 8, pop));
        }
        let bump = 0;
        for (const ta of n.arrivals) { const dt = t - ta; if (dt >= 0 && dt < 0.4) bump = Math.max(bump, 1 - dt / 0.4); }
        const pop = lerp(0.9, 1, ease.outBack(prog(t, a0, a0 + 0.55))) * (1 + 0.05 * bump * bump);
        n.g.setAttribute("transform", scaleAbout(n.cx, n.cy, pop));
        n.g.style.opacity = (1 - 0.62 * dimOf(t, n.id)).toFixed(3);
      }
      for (const f of flights) {
        const done = t - f.t1;
        if (f.wait && t >= f.wait.t && t < f.t0) {
          // waiting at the sender: a still dot that popped in
          f.gp.style.display = "";
          const pin = ease.outBack(prog(t, f.wait.t, f.wait.t + 0.3));
          f.parts.forEach((c, j) => { c.setAttribute("cx", f.wait.x.toFixed(1)); c.setAttribute("cy", f.wait.y.toFixed(1)); c.style.opacity = j === 2 ? "1" : "0"; });
          f.parts[2].setAttribute("r", (11.5 * clamp(pin, 0, 1.3)).toFixed(2));
          f.parts[2].style.fill = f.color;
          f.gp.style.opacity = "1";
          continue;
        }
        if (t < f.t0 || done > 0.4) { f.gp.style.display = "none"; continue; }
        f.gp.style.display = "";
        const q = clamp((t - f.t0) / (f.t1 - f.t0));
        const blend = f.wait ? 1 - ease.outQuart(prog(t, f.t0, f.t0 + 0.16)) : 0; // from its place in the stack
        const at = (u) => {
          const v = ease.inOutSine(clamp(u)) * f.stop;
          const p = f.E.guide.getPointAtLength(f.E.L * (f.rev ? 1 - v : v));
          return blend > 0 ? { x: lerp(p.x, f.wait.x, blend), y: lerp(p.y, f.wait.y, blend) } : p;
        };
        [q - 0.14, q - 0.07, q].forEach((u, j) => {
          const p = at(u);
          f.parts[j].setAttribute("cx", p.x.toFixed(1));
          f.parts[j].setAttribute("cy", p.y.toFixed(1));
          f.parts[j].style.opacity = j === 2 ? "1" : u < 0 ? "0" : String(0.25 + j * 0.25);
        });
        const head = f.parts[2];
        if (done > 0 && f.stop < 1) {
          // blocked: the packet swells, turns red and fades
          const b = ease.outQuart(clamp(done / 0.4));
          head.setAttribute("r", (11.5 + 16 * b).toFixed(1));
          head.style.fill = mix(f.color, "var(--pen)", Math.min(1, b * 2));
          f.gp.style.opacity = (1 - b).toFixed(3);
        } else {
          head.setAttribute("r", "11.5");
          head.style.fill = f.color;
          f.gp.style.opacity = (Math.min(1, (t - f.t0) / 0.08) * (1 - clamp(done / 0.15))).toFixed(3);
        }
      }
    },
  };
}

// ── ring: a hash ring ────────────────────────────────────────────────────────────────────────────
function ringStage(ctx) {
  const { d, H, acts } = ctx;
  const nK = clamp(Math.round(d.keys || 12), 4, 32);
  const noun = d.noun || "keys";
  const load = d.load !== false;
  const loadH = load ? 164 : 0;
  const R = clamp((H - 110 - loadH) / 2, 160, 276);
  const RK = R - 52; // keys sit on an inner orbit, so server chips on the ring never hide them
  const blockH = 2 * R + 84 + (load ? 26 + loadH : 0);
  const top = Math.max(0, (H - blockH) / 2);
  const cx = 480, cy = top + 42 + R;
  const rad = (deg) => (deg * Math.PI) / 180;
  const pos = (deg, r = R) => [cx + Math.sin(rad(deg)) * r, cy - Math.cos(rad(deg)) * r];
  const arcD = (a0, a1, r = R) => {
    const len = a1 - a0;
    const [x0, y0] = pos(a0, r);
    if (len >= 359.5) { const [xh, yh] = pos(a0 + 180, r); return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 1 1 ${xh.toFixed(1)} ${yh.toFixed(1)} A${r} ${r} 0 1 1 ${x0.toFixed(1)} ${y0.toFixed(1)}`; }
    const [x1, y1] = pos(a1, r);
    return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${len > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };
  const norm = (a) => ((Number(a) % 360) + 360) % 360;
  const [i0] = d.intro;

  // Servers and their points on the ring (a server has one point, or several once it has virtual nodes).
  const servers = [], points = [];
  (d.servers || []).forEach((sv, k) => {
    const S = { id: sv.id, label: sv.label || sv.id, group: k, appear: i0 + 0.7 + k * 0.16, gone: NEVER };
    servers.push(S);
    points.push({ id: sv.id, server: S, angle: norm(sv.angle), appear: S.appear, gone: NEVER, vnode: false, len: track(0) });
  });

  // Keys: spread round the ring with a fixed jitter, kept clear of where servers sit or will sit.
  const r = rng(`ring-keys-${ctx.i}-${nK}`);
  const off = r() * (360 / nK);
  const fixed = [...points.map((p) => p.angle), ...acts.filter((a) => a.type === "add").map((a) => norm(a.angle))];
  const keys = Array.from({ length: nK }, (_, k) => {
    let angle = norm(off + (k + 0.5 + (r() - 0.5) * 0.5) * (360 / nK));
    // never exactly at a server, so which server owns a key is never ambiguous
    for (const f of fixed) if (angDist(angle, f) < 4) angle = norm(f + (norm(angle - f) < 180 ? 4.5 : -4.5));
    return { k, angle, owner: track(null), flashes: [], halos: [], appear: i0 + 1.0 + (k / nK) * 0.6 };
  });

  // Replay the steps: who owns each key after every change, and which keys walk where.
  const sorted = (pts) => [...pts].sort((a, b) => a.angle - b.angle);
  const NOBODY = { server: { label: "-", group: null } }; // a ring with no servers left (validate() forbids it)
  const ownerPoint = (angle, pts) => { const s = sorted(pts); return s.find((p) => p.angle >= angle) || s[0] || NOBODY; };
  const arcLen = (p, pts) => {
    if (pts.length === 1) return 360;
    const s = sorted(pts), k = s.indexOf(p), prev = s[(k - 1 + s.length) % s.length];
    return norm(p.angle - prev.angle) || 360;
  };
  const sep = ((70 / R) * 180) / Math.PI; // degrees between chips so they don't touch
  const placeVnodes = (per, live) => {
    const owners = [...new Set(live.map((p) => p.server))];
    let best = null;
    for (let attempt = 0; attempt < 90; attempt++) {
      const rr = rng(`vnodes-${ctx.i}-${attempt}`);
      const cand = [];
      let ok = true;
      for (const S of owners) for (let v = 1; v < per && ok; v++) {
        let angle = 0, tries = 0;
        do { angle = rr() * 360; tries++; } while (tries < 80 && ([...live, ...cand].some((p) => angDist(p.angle, angle) < sep) || keys.some((k) => angDist(k.angle, angle) < 3)));
        if (tries >= 80) ok = false;
        else cand.push({ id: `${S.id}~${v}`, server: S, angle, gone: NEVER, vnode: true, len: track(0) });
      }
      if (!ok) continue;
      const all = [...live, ...cand];
      const counts = owners.map((S) => keys.filter((k) => ownerPoint(k.angle, all).server === S).length);
      const arcs = owners.map((S) => all.filter((p) => p.server === S).reduce((sum, p) => sum + arcLen(p, all), 0));
      const score = (Math.max(...counts) - Math.min(...counts)) * 1000 + (Math.max(...arcs) - Math.min(...arcs));
      if (!best || score < best.score) best = { cand, score };
    }
    if (!best) ctx.issue("couldn't fit the virtual nodes on the ring");
    return best ? best.cand : [];
  };
  const pulses = [];
  let live = points.slice(), on = false, onAt = NEVER, maxCount = 1;
  const walk = (key, P, T, moved, until = NEVER) => {
    const dist = norm(P.angle - key.angle);
    const dur = 0.3 + (dist / 360) * 1.25;
    pulses.push({ from: key.angle, dist, t0: T, t1: T + dur, group: P.server.group });
    key.owner.set(T + dur, P.server.group, 0.3);
    if (moved) { key.flashes.push(T + dur); key.halos.push([T + dur, until]); cue(ctx.i, T + dur, "tick", 0.32); }
  };
  const relen = (T) => live.forEach((p) => p.len.set(T, arcLen(p, live), 0.9));
  const tally = () => servers.forEach((S) => (maxCount = Math.max(maxCount, keys.filter((k) => ownerPoint(k.angle, live).server === S).length)));
  const summary = () => servers.filter((S) => live.some((p) => p.server === S)).map((S) => {
    const own = keys.filter((k) => ownerPoint(k.angle, live).server === S).length;
    const arc = live.filter((p) => p.server === S).reduce((sum, p) => sum + arcLen(p, live), 0);
    return `${S.label} ${own} (${Math.round((arc / 360) * 100)}% of the ring)`;
  }).join(", ");
  // The followed key's fate after each change, so captions about the running example can be checked too.
  const fk = d.follow && d.follow.label ? keys[d.follow.key] : null;
  const followFate = (before) => {
    if (!fk || !live.length) return "";
    const now = ownerPoint(fk.angle, live).server, was = before && before.get(fk);
    const who = /\d/.test(d.follow.label) ? d.follow.label : `${d.follow.label} (key ${d.follow.key})`;
    return `; ${who} ${!was ? `is on ${now.label}` : was === now ? `stays on ${now.label}` : `moves from ${was.label} to ${now.label}`}`;
  };
  for (const a of acts.filter((x) => ["assign", "add", "remove", "vnodes"].includes(x.type))) {
    const T = a.at;
    const before = new Map(keys.map((k) => [k, ownerPoint(k.angle, live).server]));
    if (a.type === "assign") {
      on = true; onAt = T;
      cue(ctx.i, T + 0.25, "sweep", 0.6);
      relen(T + 0.05);
      keys.forEach((k) => walk(k, ownerPoint(k.angle, live), T + 0.25, false));
      tally();
      ctx.fact(a, `each of the ${nK} ${noun} goes to the next server clockwise; ${noun} per server: ${summary()}${followFate(null)}`);
      continue;
    }
    if (a.type === "add") {
      const S = { id: a.id, label: a.label || a.id, group: servers.length, appear: T, gone: NEVER, isNew: true };
      servers.push(S);
      const P = { id: a.id, server: S, angle: norm(a.angle), appear: T, gone: NEVER, vnode: false, len: track(0) };
      points.push(P);
      live = [...live, P];
      cue(ctx.i, T, "pop", 0.85);
    } else if (a.type === "remove") {
      cue(ctx.i, T, "down", 0.8);
      const S = servers.find((x) => x.id === a.id);
      const gone = live.filter((p) => p.server === S);
      gone.forEach((p) => { p.gone = T; p.len.set(T + 0.4, 0, 0.9); });
      if (S) S.gone = T;
      live = live.filter((p) => !gone.includes(p));
    } else if (a.type === "vnodes") {
      const extra = placeVnodes(clamp(Math.round(a.per || 3), 2, 5), live);
      extra.forEach((P, j) => { P.appear = T + (j / Math.max(1, extra.length)) * 0.7; points.push(P); cue(ctx.i, P.appear, "pop", 0.32); });
      live = [...live, ...extra];
    }
    if (!on) continue;
    if (!live.length) { ctx.issue("every server was removed; keys have nowhere to go"); continue; }
    relen(T + (a.type === "vnodes" ? 0.75 : 0.4));
    const moved = keys.filter((k) => ownerPoint(k.angle, live).server !== before.get(k));
    moved.forEach((k) => walk(k, ownerPoint(k.angle, live), T + (a.type === "vnodes" ? 0.85 : 0.5), a.type !== "vnodes", ctx.until(a)));
    tally();
    const dest = new Map();
    moved.forEach((k) => { const L = ownerPoint(k.angle, live).server.label; dest.set(L, (dest.get(L) || 0) + 1); });
    const what = a.type === "add" ? `server ${a.label || a.id} added at ${norm(a.angle)}°` : a.type === "remove" ? `server ${a.id} removed`
      : `virtual nodes added (${clamp(Math.round(a.per || 3), 2, 5)} points per server)`;
    ctx.fact(a, `${what}: ${moved.length} of ${nK} ${noun} changed server${moved.length ? ` (to ${[...dest].map(([L, c]) => `${L} ${c}`).join(", ")})` : ""}; ${noun} per server now: ${summary()}${followFate(before)}`);
    if (a.type !== "vnodes") ctx.readouts.push({ t: T + 1.3, big: `${moved.length}/${nK}`, sub: `${noun} moved`, tone: autoTone(moved.length, nK), until: ctx.until(a) });
  }

  // Drawing, back to front: the ring, owned arcs, walking keys' trails, keys, servers.
  const g = svg("g", {}, ctx.layer);
  const base = svg("path", { d: arcD(0, 360), pathLength: 1, class: "ring-base" }, g);
  const orbit = svg("path", { d: arcD(0, 360, RK), pathLength: 1, class: "ring-orbit" }, g);
  const gArcs = svg("g", {}, g), gTrails = svg("g", {}, g), gKeys = svg("g", {}, g), gChips = svg("g", {}, g);
  for (const P of points) {
    P.arc = svg("path", { class: "ring-arc" }, gArcs);
    P.arc.style.stroke = gcol(P.server.group);
    const size = P.vnode ? 58 : 78;
    const [x, y] = pos(P.angle);
    P.xy = [x, y];
    P.size = size;
    P.box = [x - size / 2, y - size / 2, x + size / 2, y + size / 2];
    P.g = svg("g", {}, gChips);
    P.ripple = svg("circle", { cx: x, cy: y, r: size * 0.7, class: "ring-ripple" }, P.g);
    const rect = svg("rect", { x: x - size / 2, y: y - size / 2, width: size, height: size, rx: size * 0.3, class: "ring-chip" }, P.g);
    rect.style.stroke = gcol(P.server.group);
    rect.style.fill = tint(gcol(P.server.group), 26);
    if (P.vnode) rect.style.strokeDasharray = "8 6";
    const tx = svg("text", { x, y: y + 1, class: "ring-chip-text" }, P.g);
    tx.textContent = P.server.label;
    tx.style.fontSize = `${Math.round(size * (P.server.label.length > 2 ? 0.32 : 0.42))}px`;
    P.cross = svg("path", { d: crossPath(x - size / 2 - 6, y - size / 2 - 6, x + size / 2 + 6, y + size / 2 + 6), pathLength: 1, class: "pen-stroke" }, P.g);
    P.cross.style.stroke = "var(--pen)";
  }
  for (const k of keys) {
    const [x, y] = pos(k.angle, RK);
    k.xy = [x, y];
    k.halo = svg("circle", { cx: x, cy: y, r: 19, class: "ring-halo" }, gKeys);
    k.el = svg("circle", { cx: x, cy: y, r: 10, class: "ring-key" }, gKeys);
  }
  for (const p of pulses) {
    p.trail = svg("path", { class: "ring-trail" }, gTrails);
    p.trail.style.stroke = gcol(p.group);
    p.dot = svg("circle", { r: 8.5 }, gTrails);
    p.dot.style.fill = gcol(p.group);
    p.dot.style.filter = `drop-shadow(0 0 8px ${gcol(p.group)})`;
  }

  // Load: one column per server, as tall as the number of keys it owns.
  let cols = [];
  if (load) {
    const baseY = top + 2 * R + 84 + 26 + 42 + 80, pitch = Math.min(150, 860 / Math.max(1, servers.length));
    cols = servers.map((S) => {
      const cg = svg("g", {}, g);
      const bar = svg("rect", { width: 58, rx: 10 }, cg);
      bar.style.fill = gcol(S.group);
      const num = svg("text", { class: "ring-load-num" }, cg);
      const lab = svg("text", { class: "ring-load-label" }, cg);
      lab.textContent = S.label;
      return { S, cg, bar, num, lab };
    });
    cols.baseY = baseY;
    cols.pitch = pitch;
    cols.line = svg("path", { d: `M${cx - Math.min(380, servers.length * pitch / 2 + 60)} ${baseY} L${cx + Math.min(380, servers.length * pitch / 2 + 60)} ${baseY}`, class: "ring-load-base" }, g);
  }
  const shown = (t) => servers.reduce((n, S) => n + ease.inOutCubic(prog(t, Math.max(S.appear, onAt) + 0.1, Math.max(S.appear, onAt) + 0.6)), 0);
  const owned = (S, t) => keys.reduce((n, k) => {
    const o = k.owner.at(t), p = ease.inOutSine(o.p);
    return n + (o.to === S.group ? p : 0) + (o.from === S.group ? 1 - p : 0);
  }, 0);

  return {
    readoutAnchor: { mode: "center", x: cx, y: cy - 10, maxW: 2 * (RK - 36) },
    avoid: () => [...points.map((P) => P.box), [cx - R, cy - R, cx + R, cy + R]],
    followAt: (f) => {
      const K = keys[f.key];
      if (!K) return null;
      // Beside a server, its circle covers the server's chip and the eye reads it as that server's key.
      const clear = (k) => points.every((P) => angDist(P.angle, k.angle) >= 10);
      const near = points.filter((P) => angDist(P.angle, K.angle) < 10);
      if (near.length) {
        const what = `follow: key ${f.key} sits ${Math.round(angDist(near[0].angle, K.angle))}° from ${near[0].vnode ? "a virtual node of " : "server "}${near[0].server.label}, so its circle hides the server and it reads as that server's`;
        const ok = keys.filter(clear).map((k) => k.k);
        ctx.issue(`${what}; follow a key mid-arc`);
        // The fact check reads facts, not layout warnings: say it there too, with keys that would work.
        if (acts.length) ctx.fact(acts[0], `PROBLEM: ${what}. Keys clear of every server here: ${ok.length ? ok.join(", ") : "none"}; follow one of those (the same number in every scene) or none`);
      }
      const [x, y] = pos(K.angle, RK), [tx, ty] = pos(K.angle, R + 84);
      return { box: [x - 22, y - 22, x + 22, y + 22], from: [x, y], tag: [clamp(tx, 110, 850), ty] };
    },
    boxOf: (a) => {
      const P = points.find((p) => !p.vnode && (p.server.id === a.node || p.server.label === a.node));
      return P ? P.box : null;
    },
    render(t) {
      drawPath(base, t, i0, i0 + 0.9);
      drawPath(orbit, t, i0 + 0.25, i0 + 1.1);
      for (const P of points) {
        const len = P.len.num(t);
        P.arc.style.display = len > 0.4 ? "" : "none";
        if (len > 0.4) P.arc.setAttribute("d", arcD(P.angle - len, P.angle));
        if (t < P.appear) { P.g.style.display = "none"; continue; }
        P.g.style.display = "";
        const pin = ease.outBack(prog(t, P.appear, P.appear + 0.5));
        const out = ease.inOutSine(prog(t, P.gone + 0.35, P.gone + 0.9));
        P.g.style.opacity = (Math.min(1, prog(t, P.appear, P.appear + 0.2)) * (1 - out * 0.85)).toFixed(3);
        P.g.setAttribute("transform", scaleAbout(P.xy[0], P.xy[1], lerp(0.4, 1, pin)));
        if (P.gone < NEVER) drawPath(P.cross, t, P.gone, P.gone + 0.4); else P.cross.style.opacity = "0";
        const rp = P.server.isNew && !P.vnode ? prog(t, P.appear + 0.2, P.appear + 1.5) : 1;
        P.ripple.style.opacity = rp > 0 && rp < 1 ? (0.9 * (1 - rp)).toFixed(3) : "0";
        P.ripple.setAttribute("r", (P.size * (0.7 + 0.6 * ease.outQuart(rp))).toFixed(1));
      }
      for (const k of keys) {
        if (t < k.appear) { k.el.style.display = "none"; continue; }
        k.el.style.display = "";
        const o = k.owner.at(t);
        k.el.style.fill = mix(gcol(o.from), gcol(o.to), ease.inOutSine(o.p));
        let flash = 0;
        for (const f of k.flashes) { const dt = t - f; if (dt >= 0 && dt < 0.6) flash = Math.max(flash, 1 - dt / 0.6); }
        k.el.setAttribute("r", (10 * ease.outBack(prog(t, k.appear, k.appear + 0.4)) + 7 * Math.sin(Math.PI * flash) * (flash > 0 ? 1 : 0)).toFixed(2));
        // a key that just moved keeps a ring round it for the rest of the step, so you can count them
        let halo = 0;
        for (const [h0, h1] of k.halos) halo = Math.max(halo, ease.outQuart(prog(t, h0, h0 + 0.4)) * (1 - prog(t, h1, h1 + 0.3)));
        k.halo.style.opacity = halo.toFixed(3);
      }
      for (const p of pulses) {
        const after = t - p.t1;
        if (t < p.t0 || after > 0.5) { p.trail.style.display = p.dot.style.display = "none"; continue; }
        p.trail.style.display = p.dot.style.display = "";
        const q = ease.inOutSine(prog(t, p.t0, p.t1));
        const a = p.from + p.dist * q;
        const [x, y] = pos(a, RK);
        p.dot.setAttribute("cx", x.toFixed(1));
        p.dot.setAttribute("cy", y.toFixed(1));
        p.dot.style.opacity = (after > 0 ? 0 : 1).toString();
        if (p.dist * q > 1) p.trail.setAttribute("d", arcD(p.from, a, RK)); else p.trail.setAttribute("d", "");
        p.trail.style.opacity = (0.85 * (1 - clamp(after / 0.5))).toFixed(3);
      }
      if (cols.length) {
        const m = shown(t);
        cols.line.style.opacity = (0.5 * ease.outQuart(prog(t, onAt, onAt + 0.5))).toFixed(3);
        let j = 0;
        for (const c of cols) {
          const vis = ease.inOutCubic(prog(t, Math.max(c.S.appear, onAt) + 0.1, Math.max(c.S.appear, onAt) + 0.6));
          if (vis <= 0) { c.cg.style.display = "none"; j++; continue; }
          c.cg.style.display = "";
          const x = cx + (j - (m - 1) / 2) * cols.pitch;
          const n = owned(c.S, t);
          const h = Math.max(4, (n / maxCount) * 80);
          c.bar.setAttribute("x", (x - 29).toFixed(1));
          c.bar.setAttribute("y", (cols.baseY - h).toFixed(1));
          c.bar.setAttribute("height", h.toFixed(1));
          c.num.setAttribute("x", x.toFixed(1));
          c.num.setAttribute("y", (cols.baseY - h - 14).toFixed(1));
          c.num.textContent = String(Math.round(n));
          c.lab.setAttribute("x", x.toFixed(1));
          c.lab.setAttribute("y", (cols.baseY + 38).toFixed(1));
          c.cg.style.opacity = (vis * (c.S.gone < NEVER && t > c.S.gone + 0.6 ? 0.45 : 1)).toFixed(3);
          j++;
        }
      }
    },
  };
}

// ── cells: a keyspace, a hash table, a bit array ─────────────────────────────────────────────────
function cellsStage(ctx) {
  const { d, H, acts } = ctx;
  const labels = Array.isArray(d.cellLabels) && d.cellLabels.length ? d.cellLabels.map(String) : Array.from({ length: Math.round(d.cells || 12) }, (_, k) => String(k));
  const n = labels.length;
  const cols = clamp(Math.round(d.cols || (n <= 6 ? n : n <= 16 ? 4 : 6)), 1, 8), rows = Math.ceil(n / cols);
  const noun = d.noun || "keys";
  const fills = acts.filter((a) => a.type === "fill");
  const hasChip = fills.some((a) => a.label);
  const chipH = hasChip ? 112 : 0, legendH = 84, readH = acts.some((a) => a.type === "readout") || fills.length > 1 || ctx.steps.some((st) => st.ask) ? 92 : 0;
  const gap = 18;
  const size = Math.min(150, (920 - (cols - 1) * gap) / cols, (H - chipH - legendH - readH - 20 - (rows - 1) * gap) / rows);
  if (size < 70) ctx.issue(`cells are only ${Math.round(size)}px; use fewer cells`);
  const gridW = cols * size + (cols - 1) * gap, gridH = rows * size + (rows - 1) * gap;
  const y0 = Math.max(0, (H - (chipH + gridH + legendH + readH)) / 2);
  const gridTop = y0 + chipH, gx = 480 - gridW / 2;
  const g = svg("g", {}, ctx.layer);
  const [i0, i1] = d.intro;

  const cells = labels.map((lab, k) => {
    const x = gx + (k % cols) * (size + gap), y = gridTop + Math.floor(k / cols) * (size + gap);
    const cg = svg("g", {}, g);
    const rect = svg("rect", { x, y, width: size, height: size, rx: Math.round(size * 0.18), class: "cell" }, cg);
    const tx = svg("text", { x: x + size / 2, y: y + size / 2 + 2, class: "cell-text" }, cg);
    tx.style.fontSize = `${Math.round(clamp(size * 0.3, 22, 40) * (lab.length > 3 ? 0.8 : 1))}px`;
    const dot = svg("circle", { cx: x + size - 14, cy: y + 14, r: 7.5, class: "cell-moved" }, cg);
    const num = parseInt((String(lab).match(/\d+/) || [])[0], 10); // "k7" → 7; no digits → its index
    return { k, x, y, cg, rect, tx, dot, value: Number.isFinite(num) ? num : k, group: track(null), text: track(lab), moved: track(false), flips: [], box: [x, y, x + size, y + size], appear: i0 + (k / n) * Math.max(0.3, i1 - i0 - 0.4) };
  });

  // Replay fills and sets: each cell's owner over time, and which ones changed owner.
  const groupFirst = new Map();
  const noteGroup = (gIdx, t) => { if (gIdx !== null && !groupFirst.has(gIdx)) groupFirst.set(gIdx, t); };
  const chips = [];
  for (const a of acts) {
    if (a.type === "fill") {
      const values = Array.isArray(a.values) && a.values.length ? a.values : cells.map((c) => ((c.value % a.mod) + a.mod) % a.mod);
      let moved = 0, refill = false;
      const fc = d.follow && d.follow.label ? cells[d.follow.cell] : null;
      const fWas = fc ? fc.group.value(a.at - 0.001) : null;
      cells.forEach((c, k) => {
        const v = values[k] === undefined || values[k] === null ? null : Math.round(values[k]);
        const prev = c.group.value(a.at - 0.001);
        const at = a.at + 0.25 + k * Math.min(0.045, 0.7 / n);
        if (prev !== null) refill = true;
        if (prev !== null && v !== prev) {
          moved++; c.flips.push(at); c.moved.set(at + 0.25, true, 0.3); cue(ctx.i, at + 0.1, "flip", 0.32);
          if (ctx.until(a) < NEVER) c.moved.set(ctx.until(a), false, 0.3);
        } else c.moved.set(at, false, 0.2);
        c.group.set(at, v, prev === null ? 0.35 : 0.5);
        noteGroup(v, at);
      });
      chips.push({ t: a.at, text: a.label || null }); // an unlabelled fill takes the last rule away
      if (!refill) cue(ctx.i, a.at + 0.25, "sweep", 0.5);
      if (refill) ctx.readouts.push({ t: a.at + a.dur - 0.25, text: `${moved} of ${n} ${noun} moved`, tone: autoTone(moved, n), until: ctx.until(a) });
      const per = new Map();
      values.forEach((v, k) => { if (k < n && v !== undefined && v !== null) { const G = d.groups?.[Math.round(v)] || `group ${Math.round(v)}`; per.set(G, (per.get(G) || 0) + 1); } });
      let fate = "";
      if (fc) {
        const gName = (v) => (v === null || v === undefined ? "no one" : d.groups?.[Math.round(v)] || `group ${Math.round(v)}`);
        const now = values[d.follow.cell] === undefined || values[d.follow.cell] === null ? null : Math.round(values[d.follow.cell]);
        const who = /\d/.test(d.follow.label) ? d.follow.label : `${d.follow.label} (cell ${labels[d.follow.cell] ?? d.follow.cell})`;
        fate = `; ${who} ${fWas === null ? `is on ${gName(now)}` : fWas === now ? `stays on ${gName(now)}` : `moves from ${gName(fWas)} to ${gName(now)}`}`;
      }
      ctx.fact(a, `fill${a.label ? ` (${a.label})` : ""}: ${[...per].map(([G, c]) => `${G} owns ${c}`).join(", ")}${refill ? `; ${moved} of ${n} ${noun} changed owner` : ""}${fate}`);
    } else if (a.type === "set") {
      (a.cells || []).forEach((idx, j) => {
        const c = cells[idx];
        if (!c) return ctx.issue(`set: there's no cell ${idx}`);
        const at = a.at + 0.1 + j * 0.08;
        if (a.group !== undefined && a.group !== null) { c.group.set(at, Math.round(a.group), 0.35); noteGroup(Math.round(a.group), at); }
        if (a.text !== undefined) c.text.set(at, String(a.text), 0.3);
        c.moved.set(at, false, 0.2);
      });
    } else if (a.type === "clear") {
      const idx = a.cells && a.cells.length ? a.cells : cells.map((c) => c.k);
      idx.forEach((k2) => { const c = cells[k2]; if (c) { c.group.set(a.at + 0.1, null, 0.35); c.moved.set(a.at + 0.1, false, 0.2); } });
    }
  }

  // A chip with the rule ("key mod 3") above the grid, and a legend of owners below it.
  const chipEls = chips.map((c) => (c.text ? { ...c, ...pill(g, c.text, 480, y0 + 46, { cls: "cell-chip", h: 76, padX: 34, stroke: "oklch(0.73 0.148 292 / 0.55)", fill: "oklch(0.73 0.148 292 / 0.12)", color: "var(--accent-text)" }) } : c));
  const legendY = gridTop + gridH + 52;
  const groups = [...groupFirst.keys()].sort((a, b) => a - b);
  const probe = svg("text", { class: "cell-legend" }, g);
  const items = groups.map((gi) => {
    probe.textContent = (d.groups && d.groups[gi]) || `Group ${gi}`;
    return { gi, w: probe.getComputedTextLength() + 34, text: probe.textContent, at: groupFirst.get(gi) };
  });
  probe.remove();
  const totalW = items.reduce((a, it) => a + it.w, 0) + Math.max(0, items.length - 1) * 30;
  let lx = 480 - totalW / 2;
  const scaleLegend = totalW > 920 ? 920 / totalW : 1;
  const legend = svg("g", { transform: scaleLegend < 1 ? scaleAbout(480, legendY, scaleLegend) : "" }, g);
  for (const it of items) {
    it.g = svg("g", {}, legend);
    const c = svg("circle", { cx: lx + 10, cy: legendY, r: 10 }, it.g);
    c.style.fill = gcol(it.gi);
    const tx = svg("text", { x: lx + 30, y: legendY + 1, class: "cell-legend" }, it.g);
    tx.textContent = it.text;
    lx += it.w + 30;
  }
  const readY = legendY + 82;

  return {
    readoutAnchor: { mode: "pill", x: 480, y: readY },
    avoid: () => [...cells.map((c) => c.box), ...chipEls.filter((c) => c.box).map((c) => c.box)],
    followAt: (f) => { const c = cells[f.cell]; return c ? { box: c.box, tag: [(c.box[0] + c.box[2]) / 2, c.box[1] - 4] } : null; },
    boxOf: (a) => {
      const picked = (a.cells || []).map((k) => cells[k]).filter(Boolean);
      return picked.length ? union(picked.map((c) => c.box)) : null;
    },
    render(t) {
      for (const c of cells) {
        const pin = ease.outBack(prog(t, c.appear, c.appear + 0.45));
        c.cg.style.opacity = Math.min(1, prog(t, c.appear, c.appear + 0.2)).toFixed(3);
        const o = c.group.at(t);
        const flipping = o.from !== null && o.to !== null && o.from !== o.to && o.p < 1;
        let sx = 1, colour;
        if (flipping) {
          sx = Math.max(0.02, Math.abs(Math.cos(Math.PI * o.p)));
          colour = o.p < 0.5 ? o.from : o.to;
        }
        const fillP = flipping ? 1 : ease.inOutSine(o.p);
        const from = o.from === null ? null : o.from, to = o.to;
        const fillOf = (gi) => (gi === null ? "oklch(1 0 0 / 0.045)" : tint(gcol(gi), 30));
        const strokeOf = (gi) => (gi === null ? "var(--ink-4)" : gcol(gi));
        if (flipping) { c.rect.style.fill = fillOf(colour); c.rect.style.stroke = strokeOf(colour); }
        else { c.rect.style.fill = mix(fillOf(from), fillOf(to), fillP); c.rect.style.stroke = mix(strokeOf(from), strokeOf(to), fillP); }
        const filledPop = o.from === null && o.to !== null ? 1 + 0.08 * Math.sin(Math.PI * o.p) : 1;
        c.cg.setAttribute("transform", scaleAbout(c.box[0] + size / 2, c.box[1] + size / 2, sx * lerp(0.7, 1, pin) * filledPop, lerp(0.7, 1, pin) * filledPop));
        const tx = c.text.at(t);
        c.tx.textContent = tx.p < 0.5 && tx.from !== null ? tx.from : tx.to;
        c.tx.style.fill = o.to === null ? "var(--ink-3)" : "var(--ink)";
        const mv = c.moved.at(t);
        c.dot.style.opacity = ((mv.to ? mv.p : 1 - mv.p) * (mv.to || mv.from ? 1 : 0)).toFixed(3);
      }
      chipEls.forEach((c, k) => {
        if (!c.g) return;
        const next = chipEls[k + 1];
        const pin = ease.outBack(prog(t, c.t, c.t + 0.5));
        const out = next ? ease.inOutSine(prog(t, next.t, next.t + 0.25)) : 0;
        const o = Math.min(1, prog(t, c.t, c.t + 0.2)) * (1 - out);
        c.g.style.opacity = o.toFixed(3);
        c.g.style.display = o > 0.002 ? "" : "none";
        c.g.setAttribute("transform", scaleAbout(480, y0 + 46, lerp(0.75, 1, clamp(pin, 0, 1.2))));
      });
      for (const it of items) it.g.style.opacity = ease.outQuart(prog(t, it.at, it.at + 0.5)).toFixed(3);
    },
  };
}

// ── bars: amounts to compare ─────────────────────────────────────────────────────────────────────
function barsStage(ctx) {
  const { d, H, acts } = ctx;
  const bars = (d.bars || []).slice(0, 6);
  const n = bars.length;
  const unit = d.unit || "";
  const log = d.scale === "log";
  const sets = acts.filter((a) => a.type === "set");
  const all = [...bars.map((b) => Number(b.value) || 0), ...sets.flatMap((a) => (a.values || []).filter((v) => v !== null && v !== undefined).map(Number))];
  const maxV = Number(d.max) || Math.max(...all, 1e-9);
  const minPos = Math.min(...all.filter((v) => v > 0), maxV);
  const lo = log ? Math.pow(10, Math.floor(Math.log10(minPos))) / 2 : 0;
  const frac = (v) => (log ? clamp(Math.log10(Math.max(v, lo) / lo) / Math.log10((maxV * 1.02) / lo)) : clamp(v / maxV));
  const readH = acts.some((a) => a.type === "readout") || ctx.steps.some((st) => st.ask) ? 100 : 0;
  // Each row: the label above a full-width bar, so long labels never squeeze the bar.
  const labelH = 54, gap = 46;
  const bh = clamp((H - readH - n * labelH - (n - 1) * gap) / n, 56, 116);
  const rowH = labelH + bh;
  const contentH = n * rowH + (n - 1) * gap;
  const y0 = Math.max(0, (H - readH - contentH) / 2);
  const x0 = 50, x1 = 910;
  const g = svg("g", {}, ctx.layer);
  const [i0] = d.intro;
  const fmt = (v, target) => {
    const dec = Math.abs(target) < 10 && !Number.isInteger(target) ? 1 : 0;
    const s2 = Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(dec);
    return unit === "%" || unit === "×" || unit === "x" ? s2 + unit : unit ? `${s2} ${unit}` : s2;
  };
  const rows = bars.map((b, k) => {
    const y = y0 + k * (rowH + gap), by = y + labelH;
    const rg = svg("g", {}, g);
    const lab = svg("text", { x: x0 + 4, y: y + labelH / 2 - 4, class: "bar-label" }, rg);
    lab.textContent = b.label;
    svg("rect", { x: x0, y: by, width: x1 - x0, height: bh, rx: Math.min(24, bh / 3), class: "bar-track" }, rg);
    const bar = svg("rect", { x: x0, y: by, height: bh, rx: Math.min(24, bh / 3) }, rg);
    const colour = b.tone ? TONE[b.tone] : gcol(k);
    bar.style.fill = tint(colour, 58);
    bar.style.stroke = colour;
    bar.style.strokeWidth = "3";
    const val = svg("text", { y: by + bh / 2 + 1, class: "bar-value" }, rg);
    val.style.fontSize = `${Math.round(clamp(bh * 0.42, 30, 46))}px`;
    const v = track(0).set(i0 + 0.3 + k * 0.14, Number(b.value) || 0, 1.0);
    if (k === 0) cue(ctx.i, i0 + 0.3, "rise", 0.45);
    const targets = [[i0, Number(b.value) || 0]];
    for (const a of sets) {
      const nv = a.values && a.values[k];
      if (nv === null || nv === undefined) continue;
      v.set(a.at + 0.1 + k * 0.08, Number(nv), 0.9);
      if (k === 0) cue(ctx.i, a.at + 0.1, "rise", 0.55);
      targets.push([a.at, Number(nv)]);
    }
    return { b, k, y, by, rg, bar, val, v, targets, appear: i0 + k * 0.14 };
  });
  const barBox = (r, t) => [x0, r.by, x0 + Math.max(bh, frac(r.v.value(t)) * (x1 - x0)), r.by + bh];

  return {
    checkBeside: true,
    readoutAnchor: { mode: "pill", x: 480, y: H - 50 },
    avoid: () => rows.map((r) => [x0, r.y, x1, r.by + bh]),
    boxOf: (a) => { const r = rows.find((x) => x.b.id === a.node || x.b.label === a.node); return r ? barBox(r, a.at + 2) : null; },
    render(t) {
      for (const r of rows) {
        r.rg.style.opacity = ease.outQuart(prog(t, r.appear, r.appear + 0.4)).toFixed(3);
        const v = r.v.num(t, ease.outQuart);
        const w = Math.max(bh * 0.6, frac(v) * (x1 - x0));
        r.bar.setAttribute("width", w.toFixed(1));
        const target = [...r.targets].reverse().find(([at]) => at <= t)?.[1] ?? r.targets[0][1];
        r.val.textContent = fmt(v, target);
        const tw = r.val.getComputedTextLength();
        const inside = w > tw + 56;
        r.val.setAttribute("x", (inside ? x0 + w - 24 : x0 + w + 22).toFixed(1));
        r.val.setAttribute("text-anchor", inside ? "end" : "start");
        r.val.style.fill = "var(--ink)";
      }
    },
  };
}

// ── sequence: who sends what to whom, in order ───────────────────────────────────────────────────
function sequenceStage(ctx) {
  const { d, H, acts } = ctx;
  const actors = (d.actors || []).slice(0, 4);
  const m = actors.length;
  const pitch = m > 1 ? Math.min(330, 780 / (m - 1)) : 0;
  const tile = 120;
  const [i0, i1] = d.intro;
  const g = svg("g", {}, ctx.layer);
  const msgs = acts.filter((a) => a.type === "msg");
  const readH = acts.some((a) => a.type === "readout") || ctx.steps.some((st) => st.ask) ? 96 : 0;
  const lifeTop = tile + 66;
  const rowH = Math.min(108, (H - lifeTop - 50 - readH) / Math.max(1, msgs.length));
  const byId = new Map();
  const lifeEnd = H - readH - 10;
  actors.forEach((a, k) => {
    const x = 480 + (k - (m - 1) / 2) * pitch;
    const ag = svg("g", {}, g);
    const bg = svg("rect", { x: x - tile / 2, y: 0, width: tile, height: tile, rx: 30, class: "seq-tile" }, ag);
    const outline = svg("path", { d: sketchRect(x - tile / 2, 0, tile, tile, `seq${ctx.i}${a.id}`), pathLength: 1, class: "fl-outline" }, ag);
    outline.style.stroke = "var(--ink-3)";
    const ic = icon(ag, a.icon || guessIcon(a.label), x, tile / 2, 60);
    const lab = svg("text", { x, y: tile + 40, class: "fl-label" }, ag);
    lab.textContent = a.label;
    const life = svg("path", { d: `M${x} ${lifeTop} L${x} ${lifeEnd}`, class: "seq-life" }, g);
    byId.set(a.id, { ...a, x, ag, bg, outline, ic, lab, life, box: [x - tile / 2, 0, x + tile / 2, tile + 52], appear: i0 + k * Math.min(0.25, (i1 - i0) / Math.max(1, m)) });
  });
  const rows = msgs.map((a, k) => {
    const A = byId.get(a.from), B = byId.get(a.to);
    if (!A || !B) { ctx.issue(`msg ${a.from}→${a.to} names a missing actor`); return null; }
    const y = lifeTop + 40 + k * rowH + rowH * 0.45;
    const style = a.style || "request";
    cue(ctx.i, a.at, "tick", 0.5);
    if (style === "lost") cue(ctx.i, a.at + a.dur * 0.62, "thud", 0.75);
    const colour = style === "lost" ? "var(--pen)" : style === "reply" ? "var(--accent-text)" : "var(--ink-2)";
    let dPath, lx, ly, anchor = "middle";
    if (A === B) {
      dPath = `M${A.x + 6} ${y - 18} L${A.x + 76} ${y - 18} L${A.x + 76} ${y + 18} L${A.x + 14} ${y + 18}`;
      lx = A.x + 94; ly = y + 10; anchor = "start";
    } else {
      const dir = Math.sign(B.x - A.x), xa = A.x + dir * 10, xb = B.x - dir * 14;
      const xe = style === "lost" ? lerp(xa, xb, 0.62) : xb;
      dPath = `M${xa} ${y} L${xe} ${y}`;
      lx = (A.x + B.x) / 2; ly = y - 22;
    }
    const line = svg("path", { d: dPath, pathLength: 1, class: "seq-msg" }, g);
    line.style.stroke = colour;
    if (style === "reply") line.style.strokeDasharray = "0.03 0.022";
    const guide = svg("path", { d: dPath, fill: "none", stroke: "none" }, g);
    const L = guide.getTotalLength();
    const end = guide.getPointAtLength(L), before = guide.getPointAtLength(Math.max(0, L - 6));
    const ang = Math.atan2(end.y - before.y, end.x - before.x), hl = 18;
    const head = svg("path", { d: style === "lost"
      ? crossPath(end.x - 18, end.y - 18, end.x + 18, end.y + 18)
      : `M${(end.x - hl * Math.cos(ang - 0.5)).toFixed(1)} ${(end.y - hl * Math.sin(ang - 0.5)).toFixed(1)} L${end.x.toFixed(1)} ${end.y.toFixed(1)} L${(end.x - hl * Math.cos(ang + 0.5)).toFixed(1)} ${(end.y - hl * Math.sin(ang + 0.5)).toFixed(1)}`, pathLength: 1, class: style === "lost" ? "pen-stroke" : "seq-head" }, g);
    head.style.stroke = colour;
    const lab = svg("text", { x: lx, y: ly, class: "seq-label", "text-anchor": anchor }, g);
    lab.textContent = a.text || "";
    const room = A === B ? 940 - lx : Math.abs(B.x - A.x) + 40;
    const tw = lab.getComputedTextLength();
    if (tw > room) lab.style.fontSize = `${Math.max(20, Math.floor((30 * room) / tw))}px`;
    const dot = svg("circle", { r: 9 }, g);
    dot.style.fill = colour;
    dot.style.filter = `drop-shadow(0 0 8px ${colour})`;
    return { a, line, guide, L, head, lab, dot, box: [Math.min(lx - tw / 2, A.x, B.x), ly - 34, Math.max(lx + tw / 2, A.x, B.x), y + 10] };
  }).filter(Boolean);

  return {
    readoutAnchor: { mode: "pill", x: 480, y: H - 48 },
    avoid: () => [...[...byId.values()].map((A) => A.box), ...rows.map((r) => r.box)],
    boxOf: (a) => { const A = byId.get(a.node) || [...byId.values()].find((x) => x.label === a.node); return A ? A.box : null; },
    render(t) {
      for (const A of byId.values()) {
        const a0 = A.appear;
        A.ag.style.opacity = ease.outQuart(prog(t, a0, a0 + 0.35)).toFixed(3);
        drawPath(A.outline, t, a0, a0 + 0.6);
        drawPath(A.ic.p, t, a0 + 0.1, a0 + 0.8);
        A.life.style.opacity = (0.7 * ease.outQuart(prog(t, a0 + 0.3, a0 + 0.8))).toFixed(3);
      }
      for (const r of rows) {
        const a0 = r.a.at, a1 = a0 + 0.6;
        if ((r.a.style || "request") === "reply") {
          // a dashed reply can't be drawn on with a dash offset, so it fades in behind its dot
          r.line.style.strokeDasharray = "0.03 0.022";
          r.line.style.strokeDashoffset = "0";
          r.line.style.opacity = ease.outQuart(prog(t, a0, a1)).toFixed(3);
        } else drawPath(r.line, t, a0, a1);
        drawPath(r.head, t, a1 - 0.05, a1 + 0.25);
        r.lab.style.opacity = ease.outQuart(prog(t, a0 + 0.2, a0 + 0.6)).toFixed(3);
        const q = prog(t, a0, a1);
        if (q > 0 && q < 1) {
          const p = r.guide.getPointAtLength(r.L * ease.outQuart(q));
          r.dot.style.display = "";
          r.dot.setAttribute("cx", p.x.toFixed(1));
          r.dot.setAttribute("cy", p.y.toFixed(1));
        } else r.dot.style.display = "none";
      }
    },
  };
}

// ── shared by bucket and queue: a card with an icon and a label, and a counter badge ────────────────
function endCard(parent, cx, cy, w, h, iconName, label, seed) {
  const x0 = cx - w / 2, y0 = cy - h / 2;
  const g = svg("g", {}, parent);
  const glow = svg("rect", { x: x0 - 6, y: y0 - 6, width: w + 12, height: h + 12, rx: 32, class: "fl-glow" }, g);
  const bg = svg("rect", { x: x0, y: y0, width: w, height: h, rx: 28 }, g);
  bg.style.fill = NODE_STATE.ok.fill;
  const outline = svg("path", { d: sketchRect(x0, y0, w, h, seed), pathLength: 1, class: "fl-outline" }, g);
  const ic = icon(g, iconName, cx, y0 + h * 0.38, Math.min(72, h * 0.42));
  const text = svg("text", { x: cx, y: y0 + h * 0.79, class: "fl-label" }, g);
  text.textContent = label;
  const fs = h >= 150 ? 34 : 30;
  text.style.fontSize = `${fs}px`;
  const tw = text.getComputedTextLength();
  if (tw > w - 26) text.style.fontSize = `${Math.max(20, Math.floor((fs * (w - 26)) / tw))}px`;
  const badge = svg("g", {}, g);
  const badgeDot = svg("circle", { cx: x0 + w - 8, cy: y0 + 8, r: 28, class: "fl-badge" }, badge);
  const badgeText = svg("text", { x: x0 + w - 8, y: y0 + 9, class: "fl-badge-text" }, badge);
  return {
    g, glow, outline, ic, text, box: [x0, y0, x0 + w, y0 + h],
    /** Draw in from t0; `lit` (0–1) and `tone` light it up; `count` shows a badge (null hides it). */
    render(t, t0, { lit = 0, tone = "var(--accent)", count = null, countSince = -NEVER, countTone = "var(--accent)" } = {}) {
      if (t < t0) { g.style.display = "none"; return; }
      g.style.display = "";
      drawPath(outline, t, t0, t0 + 0.6);
      bg.style.opacity = ease.outQuart(prog(t, t0, t0 + 0.35)).toFixed(3);
      drawPath(ic.p, t, t0 + 0.1, t0 + 0.85);
      text.style.opacity = ease.outQuart(prog(t, t0 + 0.3, t0 + 0.7)).toFixed(3);
      outline.style.stroke = mix("var(--ink-3)", tone, lit);
      glow.style.fill = tone;
      glow.style.opacity = (0.55 * lit).toFixed(3);
      if (count === null) badge.style.display = "none";
      else {
        badge.style.display = "";
        badgeText.textContent = String(count);
        badgeDot.style.fill = countTone;
        const pop = 1 + 0.35 * (1 - ease.outQuart(prog(t, countSince, countSince + 0.4)));
        badge.setAttribute("transform", scaleAbout(x0 + w - 8, y0 + 8, pop));
      }
    },
  };
}
/** A value that steps at given times: [{ t, v }] sorted; the last one at or before t. */
const stepAt = (events, t, v0) => { let v = v0; for (const e of events) { if (e.t <= t) v = e.v; else break; } return v; };
/** The last event at or before t, if it was less than `within` seconds ago. */
const recent = (events, t, within) => { let hit = null; for (const e of events) { if (e.t <= t) hit = e; else break; } return hit && t - hit.t < within ? hit : null; };
const ownReadout = (ctx, a) => (ctx.steps.find((st) => (st.do || []).includes(a))?.do || []).some((x) => x.type === "readout");

// ── bucket: a token bucket in front of a service (rate limiting) ─────────────────────────────────
// Each request takes a token to pass; with none left it's rejected. Tokens come back with `refill`, up to
// the bucket's capacity. Who got through is computed, not typed.
function bucketStage(ctx) {
  const { d, H, acts } = ctx;
  const cap = clamp(Math.round(d.capacity || 5), 1, 10);
  const start = clamp(Math.round(d.tokens ?? cap), 0, cap);
  const [i0] = d.intro;
  const readH = 110;
  const cols = cap <= 5 ? cap : Math.ceil(cap / 2), rowsN = cap <= 5 ? 1 : 2;
  const tr = 40, gap = 20, pad = 32;
  const bw = Math.max(300, cols * 2 * tr + (cols - 1) * gap + 2 * pad), bh = rowsN * 2 * tr + (rowsN - 1) * gap + 2 * pad + 16;
  const cardW = 200, cardH = 190;
  const blockH = cardH / 2 + 120 + bh + (d.rate ? 140 : 84);
  const lineY = Math.max(0, (H - readH - blockH) / 2) + cardH / 2;
  const srcX = 110, dstX = 850, gateX = 480;
  const bx0 = gateX - bw / 2, bx1 = gateX + bw / 2, by0 = lineY + 120, by1 = by0 + bh;
  const g = svg("g", {}, ctx.layer);

  const line = svg("path", { d: `M${srcX + cardW / 2 + 10} ${lineY} L${dstX - cardW / 2 - 10} ${lineY}`, pathLength: 1, class: "fl-edge" }, g);
  const pipe = svg("path", { d: `M${gateX} ${lineY + 56} L${gateX} ${by0 - 8}`, class: "seq-life" }, g);
  const bucket = svg("path", {
    d: `M${bx0 - 14} ${by0} L${bx0 + 4} ${by1 - 26} Q${bx0 + 8} ${by1} ${bx0 + 36} ${by1} L${bx1 - 36} ${by1} Q${bx1 - 8} ${by1} ${bx1 - 4} ${by1 - 26} L${bx1 + 14} ${by0}`,
    pathLength: 1, class: "fl-outline bk-bucket",
  }, g);
  const gate = svg("rect", { x: gateX - 8, y: lineY - 54, width: 16, height: 108, rx: 8 }, g);
  const count = svg("text", { x: gateX, y: by1 + 60, class: "st-count" }, g);
  let rate = null;
  if (d.rate) { rate = svg("text", { x: gateX, y: by1 + 118, class: "st-rate" }, g); rate.textContent = d.rate; }
  const src = endCard(g, srcX, lineY, cardW, cardH, "users", d.source || "Clients", `bk${ctx.i}s`);
  const dst = endCard(g, dstX, lineY, cardW, cardH, "server", d.target || "API", `bk${ctx.i}d`);
  const gTokens = svg("g", {}, g), gPackets = svg("g", {}, g);

  const slotXY = (k) => [bx0 + (bw - (cols * 2 * tr + (cols - 1) * gap)) / 2 + tr + (k % cols) * (2 * tr + gap), by1 - pad - tr - Math.floor(k / cols) * (2 * tr + gap)];
  const coin = (parent) => {
    const cg = svg("g", {}, parent);
    const c = svg("circle", { r: tr, class: "bk-token" }, cg);
    svg("circle", { r: tr * 0.52, class: "bk-token-in" }, cg);
    return { cg, c };
  };
  // Replay in time order, so actions that run together (`with`) interleave as drawn: who passes, who's
  // turned away, and how many tokens are left after each change. Each token is its own coin: it lands in
  // the next free slot, and a request takes the top one.
  const coins = [], occupant = Array(cap).fill(null);
  const addCoin = (slot, born, land, kind) => { const c = { slot, xy: slotXY(slot), born, land, kind, used: NEVER, flight: 0.32, ...coin(gTokens) }; coins.push(c); return c; };
  for (let k = 0; k < start; k++) { const t = i0 + 0.6 + k * 0.07; occupant[k] = addCoin(k, t, t, "init"); }
  const events = [];
  for (const a of acts) {
    const n = clamp(Math.round(a.n || 1), 1, 10);
    if (a.type === "request") for (let j = 0; j < n; j++) { const t0 = a.at + j * 0.32, tg = t0 + 0.55; events.push({ t: tg - 0.32, a, kind: "request", t0, tg }); }
    else if (a.type === "refill") for (let j = 0; j < n; j++) { const t0 = a.at + j * 0.25; events.push({ t: t0 + 0.4, a, kind: "refill", t0, j }); }
  }
  events.sort((x, y) => x.t - y.t); // stable: ties keep storyboard order
  events.forEach((e, k) => (e.o = k));
  let order = events.length;
  const counts = [], requests = [], spills = [], gateHits = [], allowedTimes = [], stats = new Map();
  // A request that finds no token is turned away when it reaches the gate, not before: a token that lands
  // while it's on its way goes straight to it, so the picture never shows a token beside a rejection.
  const waiting = [];
  const decide = (e, st, ok) => {
    if (ok) { st.A++; allowedTimes.push(e.tg + 0.5); cue(ctx.i, e.tg, "flip", 0.5); }
    else { st.R++; cue(ctx.i, e.tg, "thud", 0.7); }
    requests.push({ t0: e.t0, tg: e.tg, ok });
    gateHits.push({ t: e.tg, v: ok });
    st.last = Math.max(st.last, e.tg);
  };
  let tokens = start;
  while (events.length) {
    let m = 0;
    for (let q = 1; q < events.length; q++) if (events[q].t < events[m].t || (events[q].t === events[m].t && events[q].o < events[m].o)) m = q;
    const e = events.splice(m, 1)[0];
    if (!stats.has(e.a)) stats.set(e.a, { A: 0, R: 0, added: 0, spilled: 0, tokens, last: e.a.at });
    const st = stats.get(e.a);
    if (e.kind === "request") {
      cue(ctx.i, e.t0, "tick", 0.3);
      if (tokens > 0) {
        tokens--;
        occupant[tokens].used = e.t;
        occupant[tokens] = null;
        decide(e, st, true);
      } else {
        waiting.push(e);
        events.push({ t: e.tg, o: order++, a: e.a, kind: "gate", req: e });
      }
    } else if (e.kind === "gate") {
      const k = waiting.indexOf(e.req);
      if (k >= 0) { waiting.splice(k, 1); decide(e.req, st, false); } // still no token: turned away
    } else if (waiting.length) {
      const r = waiting.shift();
      const c = addCoin(tokens, e.t0, e.t, "refill");
      c.used = e.t;
      c.flight = Math.max(0.18, r.tg - e.t);
      st.added++; st.handed = (st.handed || 0) + 1;
      cue(ctx.i, e.t, "pop", 0.45);
      decide(r, stats.get(r.a), true);
    } else if (tokens < cap) {
      occupant[tokens] = addCoin(tokens, e.t0, e.t, "refill");
      tokens++; st.added++;
      cue(ctx.i, e.t, "pop", 0.45);
    } else {
      st.spilled++;
      spills.push({ t: e.t0, x: gateX + (e.j % 2 ? 1 : -1) * (40 + 20 * (e.j % 3)), ...coin(gTokens) });
      cue(ctx.i, e.t, "thud", 0.35);
    }
    counts.push({ t: e.t, v: tokens });
    st.tokens = tokens;
  }
  counts.sort((x, y) => x.t - y.t);
  gateHits.sort((x, y) => x.t - y.t);
  const allowedAt = allowedTimes.sort((x, y) => x - y).map((t, k) => ({ t, v: k + 1 }));
  // What each action did, now that the replay is done (tokens: how many were left after its last event).
  const all = (k, what) => (k === 1 ? what : k === 2 ? `both ${what}` : `all ${k} ${what}`);
  for (const a of acts) {
    const st = stats.get(a);
    if (!st) continue;
    if (a.type === "request") {
      const { A, R } = st, n = A + R;
      ctx.fact(a, `${n} request${n === 1 ? "" : "s"} arrived: ${A} allowed, ${R} rejected${R ? ` (no token left for ${R === 1 ? "it" : "them"})` : ""}; ${st.tokens} of ${cap} tokens left`);
      if (!ownReadout(ctx, a)) ctx.readouts.push({ t: st.last + 0.45, text: R ? (A ? `${A} allowed · ${R} rejected` : all(R, "rejected")) : all(A, "allowed"), tone: R ? "bad" : "good", until: ctx.until(a) });
    } else {
      ctx.fact(a, `refilled ${st.added} token${st.added === 1 ? "" : "s"}${st.handed ? ` (${st.handed === st.added ? (st.added === 1 ? "it" : "all") : st.handed} went straight to ${st.handed === 1 ? "a request" : "requests"} waiting at the gate)` : ""}${st.spilled ? `; ${st.spilled} more didn't fit (it holds ${cap})` : ""}; ${st.tokens} of ${cap} tokens now`);
    }
  }
  const packets = requests.map((r) => {
    const gp = svg("g", {}, gPackets);
    const parts = [svg("circle", { r: 5 }, gp), svg("circle", { r: 7.5 }, gp), svg("circle", { r: 11.5 }, gp)];
    return { ...r, gp, parts };
  });
  const x0Line = srcX + cardW / 2 + 10, x1Line = dstX - cardW / 2 - 10;

  return {
    readoutAnchor: { mode: "pill", x: 480, y: H - 50 },
    avoid: () => [src.box, dst.box, [bx0 - 14, by0, bx1 + 14, by1], [x0Line, lineY - 54, x1Line, lineY + 54], [gateX - 180, by1 + 20, gateX + 180, by1 + (d.rate ? 140 : 76)]],
    boxOf: (a) => {
      const id = String(a.node || "").toLowerCase();
      if (id === "source" || id === String(d.source || "clients").toLowerCase()) return src.box;
      if (id === "target" || id === String(d.target || "api").toLowerCase()) return dst.box;
      if (id === "bucket") return [bx0 - 14, by0, bx1 + 14, by1];
      if (id === "gate") return [gateX - 30, lineY - 50, gateX + 30, lineY + 50];
      return null;
    },
    render(t) {
      src.render(t, i0);
      dst.render(t, i0 + 0.15, { lit: recent(allowedAt, t, 0.5) ? 1 - prog(t, recent(allowedAt, t, 0.5).t, recent(allowedAt, t, 0.5).t + 0.5) : 0, count: allowedAt.length && t >= allowedAt[0].t ? stepAt(allowedAt, t, 0) : null, countSince: recent(allowedAt, t, 1)?.t ?? -NEVER });
      drawPath(line, t, i0 + 0.3, i0 + 0.9);
      drawPath(bucket, t, i0 + 0.25, i0 + 0.95);
      pipe.style.opacity = ease.outQuart(prog(t, i0 + 0.6, i0 + 1.0)).toFixed(3);
      const hit = recent(gateHits, t, 0.45);
      gate.style.opacity = ease.outQuart(prog(t, i0 + 0.4, i0 + 0.8)).toFixed(3);
      gate.style.fill = hit ? mix(hit.v ? "var(--accent)" : "var(--pen)", "var(--ink-4)", prog(t, hit.t + 0.15, hit.t + 0.45)) : "var(--ink-4)";
      const left = stepAt(counts, t, start);
      count.textContent = `${left} of ${cap} token${cap === 1 ? "" : "s"}`;
      count.style.opacity = ease.outQuart(prog(t, i0 + 0.7, i0 + 1.1)).toFixed(3);
      count.style.fill = left === 0 && t > i0 + 1 ? "var(--pen)" : "";
      if (rate) rate.style.opacity = ease.outQuart(prog(t, i0 + 0.8, i0 + 1.2)).toFixed(3);
      for (const c of coins) {
        if (t < c.born || t >= c.used + c.flight) { c.cg.style.display = "none"; continue; }
        const [x, y] = c.xy;
        let px = x, py = y, sc = 1, o = 1;
        if (t >= c.used) { const p = prog(t, c.used, c.used + c.flight); px = lerp(x, gateX, ease.inOutSine(p)); py = lerp(y, lineY, ease.inOutSine(p)); sc = lerp(1, 0.4, p); }
        else if (c.kind === "init") { sc = clamp(ease.outBack(prog(t, c.born, c.born + 0.4)), 0, 1.2); o = Math.min(1, prog(t, c.born, c.born + 0.15)); }
        else { const p = prog(t, c.born, c.land); py = lerp(by0 - 90, y, ease.inCubic(p)); o = Math.min(1, p * 3); }
        if (o <= 0.001) { c.cg.style.display = "none"; continue; }
        c.cg.style.display = "";
        c.cg.style.opacity = o.toFixed(3);
        c.cg.setAttribute("transform", `translate(${px.toFixed(1)} ${py.toFixed(1)}) scale(${sc.toFixed(3)})`);
      }
      for (const s of spills) {
        const p = prog(t, s.t, s.t + 0.4), f = prog(t, s.t + 0.4, s.t + 0.8);
        if (t < s.t || f >= 1) { s.cg.style.display = "none"; continue; }
        s.cg.style.display = "";
        s.c.style.stroke = f > 0 ? "var(--pen)" : "";
        s.cg.style.opacity = (Math.min(1, p * 3) * (1 - f)).toFixed(3);
        s.cg.setAttribute("transform", `translate(${(s.x + (f * (s.x > gateX ? 50 : -50))).toFixed(1)} ${(lerp(by0 - 90, by0 - 18, ease.inCubic(p)) + f * 30).toFixed(1)}) scale(0.8)`);
      }
      for (const P of packets) {
        const end = P.ok ? P.tg + 0.6 : P.tg + 0.55;
        if (t < P.t0 || t > end) { P.gp.style.display = "none"; continue; }
        P.gp.style.display = "";
        let x, y = lineY, o = 1, colour = "var(--ink)";
        if (t < P.tg) x = lerp(x0Line, gateX - 16, ease.inOutSine(prog(t, P.t0, P.tg)));
        else if (P.ok) { const p = prog(t, P.tg, P.tg + 0.5); x = lerp(gateX - 16, x1Line, ease.inOutSine(p)); colour = "var(--accent)"; o = 1 - prog(t, P.tg + 0.45, P.tg + 0.6); }
        else { const p = prog(t, P.tg, P.tg + 0.55); x = gateX - 16 - 40 * p; y = lineY + 80 * ease.inCubic(p); colour = "var(--pen)"; o = 1 - p; }
        P.parts.forEach((c) => (c.style.fill = colour));
        P.gp.style.filter = `drop-shadow(0 0 9px ${colour})`;
        P.gp.style.opacity = clamp(o).toFixed(3);
        P.gp.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      }
    },
  };
}

// ── queue: producers put work in, workers take it out, oldest first ─────────────────────────────
// The queue holds `capacity` items; a push into a full queue is dropped. How many wait, are dropped and
// are done is computed, not typed.
function queueStage(ctx) {
  const { d, H, acts } = ctx;
  const cap = clamp(Math.round(d.capacity || 6), 2, 8);
  const W = clamp(Math.round(d.workers || 1), 1, 3);
  const start = clamp(Math.round(d.waiting || 0), 0, cap);
  const noun = d.noun || "jobs";
  const [i0] = d.intro;
  // The sender and the worker(s) in a row on top; the queue below them, as wide as the stage, so its items
  // are big: in at the back (left, under the sender), out at the front (right, up to a worker).
  const srcW = 220, srcH = 220, wW = W === 1 ? 220 : W === 2 ? 200 : 170, wH = W === 1 ? 220 : 200;
  const oy = Math.max(0, Math.min(60, (H - 700) / 2));
  const rowY = oy + 10 + srcH / 2;
  const srcX = 10 + srcW / 2;
  const wXs = W === 1 ? [950 - wW / 2] : Array.from({ length: W }, (_, j) => 950 - wW / 2 - (W - 1 - j) * (wW + 20));
  const qx0 = 10, qx1 = 950, qh = 150, qY = rowY + srcH / 2 + 150 + qh / 2;
  const slotW = (qx1 - qx0) / cap, size = Math.min(96, slotW - 22);
  const slotX = (p) => qx1 - slotW * (p + 0.5);
  const g = svg("g", {}, ctx.layer);
  const inLine = svg("path", { d: `M${srcX} ${rowY + srcH / 2 + 10} L${srcX} ${qY - qh / 2 - 10}`, pathLength: 1, class: "fl-edge" }, g);
  const qBox = svg("rect", { x: qx0, y: qY - qh / 2, width: qx1 - qx0, height: qh, rx: 28, class: "q-box" }, g);
  const dividers = Array.from({ length: cap - 1 }, (_, k) => svg("path", { d: `M${qx0 + slotW * (k + 1)} ${qY - qh / 2 + 16} L${qx0 + slotW * (k + 1)} ${qY + qh / 2 - 16}`, class: "q-div" }, g));
  const frontLabel = svg("text", { x: qx1 - 6, y: qY + qh / 2 + 50, class: "q-end", "text-anchor": "end" }, g);
  frontLabel.textContent = "next out";
  const depthText = svg("text", { x: (qx0 + qx1) / 2 - 60, y: qY + qh / 2 + 54, class: "st-count" }, g);
  const workers = Array.from({ length: W }, (_, j) => {
    const x = wXs[j], cy = rowY;
    const fx = W === 1 ? x : slotX(0);
    const out = svg("path", { d: `M${fx} ${qY - qh / 2 - 10} L${x} ${cy + wH / 2 + 10}`, pathLength: 1, class: "fl-edge" }, g);
    return { j, x, cy, out, busy: [], card: null, freeAt: -NEVER };
  });
  const src = endCard(g, srcX, rowY, srcW, srcH, "service", d.source || "Producer", `q${ctx.i}s`);
  workers.forEach((w) => (w.card = endCard(g, w.x, w.cy, wW, wH, "worker", W === 1 ? d.target || "Worker" : `${d.target || "Worker"} ${w.j + 1}`, `q${ctx.i}w${w.j}`)));
  const doneText = svg("text", { x: wXs[0] - wW / 2 - 24, y: rowY + srcH / 2 + 84, class: "st-count", "text-anchor": "end" }, g);
  // refused items pile up beside the sender, in coral, so the count of what was turned away stays on screen
  // in the room between the sender and the first worker, two rows high (the done count sits below them);
  // past that, later refusals stack on the last place, each a few px lower, so the pile never reaches a card
  const cell = size + 14, pile0 = srcX + srcW / 2 + 40 + size / 2;
  const pileCols = clamp(Math.floor((wXs[0] - wW / 2 - 20 - (srcX + srcW / 2 + 40)) / cell), 1, 4), pileRows = 2;
  const pileCell = (k) => Math.min(k, pileCols * pileRows - 1);
  const pileOver = (k) => Math.min(4, Math.max(0, k - (pileCols * pileRows - 1))) * 8;
  const pileX = (k) => pile0 + (pileCell(k) % pileCols) * cell;
  const pileY = (k) => rowY - cell / 2 + Math.floor(pileCell(k) / pileCols) * cell + pileOver(k);
  let dropped = 0;
  const gItems = svg("g", {}, g);

  // Replay in time order, so actions that run together (`with`) interleave as drawn: every item's path (in
  // at the back, along to the front, off to a worker), drops and depth. A worker holds one item at a time,
  // so a take waits until one is free; a take that finds nothing waiting is skipped.
  const items = [], queue = [], depth = [{ t: -NEVER, v: start }], finishes = [];
  let seq = 0, taken = 0;
  const make = (born, x0, y0 = qY) => {
    const it = { n: ++seq, born, x: track(x0), y: track(y0), drop: NEVER, take: NEVER, finish: NEVER, gi: svg("g", {}, gItems) };
    it.box = svg("rect", { x: -size / 2, y: -size / 2, width: size, height: size, rx: 18, class: "q-item" }, it.gi);
    it.label = svg("text", { x: 0, y: 2, class: "q-item-text" }, it.gi);
    it.label.textContent = String(it.n);
    it.label.style.fontSize = `${Math.round(clamp(size * 0.46, 22, 36))}px`;
    items.push(it);
    return it;
  };
  for (let k = 0; k < start; k++) queue.push(make(i0 + 0.7 + k * 0.08, slotX(k)));
  const events = [];
  let order = 0;
  for (const a of acts) {
    const n = clamp(Math.round(a.n || 1), 1, 8);
    if (a.type === "push") for (let j = 0; j < n; j++) events.push({ t: a.at + j * 0.26, o: order++, a, kind: "push" });
    else if (a.type === "work") for (let j = 0; j < n; j++) events.push({ t: a.at + j * 0.3, o: order++, a, kind: "take" });
  }
  const stats = new Map();
  const one = (k) => (k === 1 ? noun.replace(/s$/, "") : noun);
  const slide = (track, t, v, d) => track.move(t, v, d, ease.inOutSine); // the ease render() uses
  while (events.length) {
    let m = 0;
    for (let q = 1; q < events.length; q++) if (events[q].t < events[m].t || (events[q].t === events[m].t && events[q].o < events[m].o)) m = q;
    const e = events.splice(m, 1)[0];
    if (!stats.has(e.a)) stats.set(e.a, { joined: 0, D: 0, k: 0, waiting: 0, taken: 0 });
    const st = stats.get(e.a);
    if (e.kind === "push") {
      const it = make(e.t, srcX, rowY + srcH / 2 - size / 2);
      cue(ctx.i, e.t, "tick", 0.35);
      if (queue.length < cap) {
        slide(it.y, e.t, qY, 0.25); // down into the back of the queue, then along to the first free place
        slide(it.x, e.t + 0.2, slotX(queue.length), 0.45);
        queue.push(it);
        st.joined++;
      } else {
        const k = dropped++; // no room: it's refused, and joins the pile beside the sender
        slide(it.x, e.t, pileX(k), 0.4);
        slide(it.y, e.t, pileY(k), 0.4);
        it.drop = e.t + 0.4;
        st.D++;
        cue(ctx.i, e.t + 0.4, "thud", 0.7);
      }
      depth.push({ t: e.t, v: queue.length });
    } else if (queue.length) {
      const w = workers.reduce((b, x) => (x.freeAt < b.freeAt ? x : b));
      if (w.freeAt > e.t + 1e-6) { e.t = w.freeAt; e.o = order++; events.push(e); continue; } // every worker is busy: wait
      const T = e.t, it = queue.shift();
      it.take = T;
      slide(it.x, T, w.x, 0.5);
      slide(it.y, T, w.cy, 0.5);
      it.finish = T + 0.5 + 0.55; // src/storyboard.mjs ITEM_SECONDS times steps by this: change both together
      w.freeAt = it.finish;
      w.busy.push([T + 0.4, it.finish]);
      queue.forEach((o, p) => slide(o.x, T + 0.1, slotX(p), 0.35));
      depth.push({ t: T, v: queue.length });
      finishes.push(it.finish);
      taken++; st.k++;
      cue(ctx.i, T, "flip", 0.45);
      cue(ctx.i, it.finish, "pop", 0.35);
    }
    st.waiting = queue.length;
    st.taken = taken;
  }
  depth.sort((x, y) => x.t - y.t);
  const doneAt = finishes.sort((x, y) => x - y).map((t, k) => ({ t, v: k + 1 }));
  // What each action did, now that the replay is done (counts as of its last event).
  for (const a of acts) {
    const st = stats.get(a);
    if (!st) continue;
    const n = clamp(Math.round(a.n || 1), 1, 8);
    if (a.type === "push") {
      ctx.fact(a, `${n} ${one(n)} arrived: ${st.joined} joined the queue${st.D ? `, ${st.D} dropped because it was full` : ""}; ${st.waiting} of ${cap} places taken`);
      if (st.D && !ownReadout(ctx, a)) ctx.readouts.push({ t: a.at + (n - 1) * 0.26 + 0.6, text: `${st.D} dropped: queue full`, tone: "bad", until: ctx.until(a) });
    } else {
      ctx.fact(a, `${W === 1 ? "the worker" : `the ${W} workers`} took ${st.k} ${one(st.k)} from the front, oldest first, ${W === 1 ? "one at a time" : "each holding one at a time"}${st.k < n ? (st.k ? ` (only ${st.k} ${st.k === 1 ? "was" : "were"} waiting)` : " (nothing was waiting)") : ""}; ${st.taken} done so far; ${st.waiting} still waiting`);
    }
  }

  return {
    readoutAnchor: { mode: "pill", x: 480, y: Math.min(H - 50, qY + qh / 2 + 140) },
    avoid: () => [src.box, ...workers.map((w) => w.card.box), [qx0, qY - qh / 2 - 20, qx1, qY + qh / 2 + 70], ...(dropped ? [[pile0 - size / 2, rowY - cell / 2 - size / 2, pile0 + (Math.min(dropped, pileCols) - 1) * cell + size / 2, rowY - cell / 2 + (dropped > pileCols ? cell : 0) + size / 2 + pileOver(dropped - 1)]] : [])],
    boxOf: (a) => {
      const id = String(a.node || "").toLowerCase();
      if (id === "source" || id === String(d.source || "producer").toLowerCase()) return src.box;
      if (id === "queue") return [qx0, qY - qh / 2, qx1, qY + qh / 2];
      if (id === "target" || id === "workers" || id === String(d.target || "worker").toLowerCase()) return union(workers.map((w) => w.card.box));
      return null;
    },
    render(t) {
      src.render(t, i0);
      workers.forEach((w, j) => {
        const busy = w.busy.reduce((m, [a, b]) => Math.max(m, prog(t, a, a + 0.15) * (1 - prog(t, b - 0.1, b + 0.2))), 0);
        w.card.render(t, i0 + 0.2 + j * 0.12, { lit: busy });
        drawPath(w.out, t, i0 + 0.5, i0 + 1.0);
      });
      drawPath(inLine, t, i0 + 0.3, i0 + 0.8);
      const qo = ease.outQuart(prog(t, i0 + 0.25, i0 + 0.7));
      const n = stepAt(depth, t, start);
      qBox.style.opacity = qo.toFixed(3);
      qBox.style.stroke = n >= cap && t > i0 + 1 ? "var(--pen)" : "";
      dividers.forEach((dv) => (dv.style.opacity = (qo * 0.8).toFixed(3)));
      frontLabel.style.opacity = ease.outQuart(prog(t, i0 + 0.8, i0 + 1.2)).toFixed(3);
      depthText.textContent = n >= cap ? `full: ${n} of ${cap} waiting` : `${n} of ${cap} waiting`;
      depthText.style.fill = n >= cap && t > i0 + 1 ? "var(--pen)" : "";
      depthText.style.opacity = ease.outQuart(prog(t, i0 + 0.6, i0 + 1.0)).toFixed(3);
      const dn = stepAt(doneAt, t, 0);
      doneText.textContent = `${dn} done`;
      doneText.style.opacity = (ease.outQuart(prog(t, i0 + 0.7, i0 + 1.1)) * (doneAt.length ? 1 : 0)).toFixed(3);
      for (const it of items) {
        const gone = it.drop < NEVER ? 0 : prog(t, it.finish, it.finish + 0.45); // refused ones stay in the pile
        if (t < it.born || gone >= 1) { it.gi.style.display = "none"; continue; }
        it.gi.style.display = "";
        const x = it.x.num(t, ease.inOutSine), y = it.y.num(t, ease.inOutSine);
        const atWorker = it.take < NEVER ? prog(t, it.take, it.take + 0.5) : 0;
        const sc = lerp(1, 0.62, atWorker) * lerp(0.6, 1, ease.outBack(prog(t, it.born, it.born + 0.3)));
        it.gi.style.opacity = (Math.min(1, prog(t, it.born, it.born + 0.15)) * (1 - gone)).toFixed(3);
        it.gi.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${sc.toFixed(3)})`);
        // brand colours carry the meaning: neutral while waiting, violet once handled, coral when refused
        const tone = it.drop <= t ? "var(--pen)" : t >= it.finish - 0.25 ? "var(--accent)" : null;
        it.box.style.fill = tone || "";
        it.label.style.fill = tone ? "var(--bg)" : "";
      }
    },
  };
}

const STAGE_BUILDERS = { flow: flowStage, ring: ringStage, cells: cellsStage, bars: barsStage, sequence: sequenceStage, bucket: bucketStage, queue: queueStage };
