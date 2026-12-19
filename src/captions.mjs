// The on-screen words as an SRT caption file, timed to the scenes.
const plain = (s) => String(s || "").replace(/[*_]/g, "").trim();

function textOf(s) {
  switch (s.type) {
    case "hook": return [s.text, s.sub];
    case "title": return [s.headline, s.sub];
    case "text": return [s.headline, s.body];
    case "diagram": return [s.headline, s.caption, ...(s.marks || []).map((m) => m.text).filter(Boolean)];
    case "list": return [s.headline, ...(s.items || []).map((it, i) => `${i + 1}. ${it}`)];
    case "compare": return [s.headline, `${s.left?.title || "Without it"}: ${(s.left?.items || []).join("; ")}`, `${s.right?.title || "With it"}: ${(s.right?.items || []).join("; ")}`];
    case "stat": return [`${s.value} ${s.label}`, s.sub];
    case "image": case "video": case "footage": return [s.headline, s.caption];
    case "cta": return [s.headline, s.url, s.sub];
    default: return [];
  }
}

const ts = (sec) => {
  const ms = Math.max(0, Math.round(sec * 1000));
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/** Cues for one scene: a visual scene gets its headline, then one cue per step; the rest one cue each. */
function cues(s) {
  if (s.type === "visual" && s.steps?.length) {
    const out = [];
    if (s.headline) out.push([s.start + 0.15, s.start + s.steps[0].start, [s.headline]]);
    s.steps.forEach((st, k) => {
      const end = k === s.steps.length - 1 ? s.duration - 0.1 : st.end;
      out.push([s.start + st.start + 0.05, s.start + end, [st.caption || st.say]]);
    });
    return out;
  }
  return [[s.start + 0.15, s.start + s.duration - 0.1, textOf(s)]];
}

/** With narration: what's said, a cue per sentence or an even part of one (up to ~8 words or 42 characters), timed to the words. */
function spokenCues(story) {
  const out = [];
  const add = (v, start) => {
    if (!v || !v.words?.length) return;
    const sentences = [];
    let cur = [];
    for (const w of v.words) { cur.push(w); if (/[.?!]$/.test(w.text)) { sentences.push(cur); cur = []; } }
    if (cur.length) sentences.push(cur);
    for (const ws of sentences) {
      const chars = ws.map((w) => w.text).join(" ").length;
      const parts = Math.max(Math.ceil(ws.length / 8), Math.ceil(chars / 42)); // even parts: no lone last word
      for (let k = 0; k < parts; k++) {
        const part = ws.slice(Math.round((k * ws.length) / parts), Math.round(((k + 1) * ws.length) / parts));
        if (part.length) out.push([start + v.at + part[0].start, start + v.at + part[part.length - 1].end + 0.05, [part.map((w) => w.text).join(" ")]]);
      }
    }
  };
  for (const s of story.scenes) {
    add(s.voice, s.start);
    for (const st of s.type === "visual" ? s.steps || [] : []) { add(st.askVoice, s.start); add(st.voice, s.start); }
  }
  out.sort((a, b) => a[0] - b[0]);
  out.forEach((c, i) => { if (out[i + 1]) c[1] = Math.min(c[1], out[i + 1][0] - 0.02); }); // cues never overlap
  return out;
}

export function srt(story) {
  if (story.narrated) {
    return spokenCues(story)
      .map(([a, b, lines], i) => `${i + 1}\n${ts(a)} --> ${ts(b)}\n${lines.map(plain).join("\n")}\n`)
      .join("\n");
  }
  return story.scenes
    .flatMap(cues)
    .map(([a, b, lines]) => [a, b, lines.map(plain).filter(Boolean)])
    .filter(([a, b, lines]) => lines.length && b > a)
    .map(([a, b, lines], i) => `${i + 1}\n${ts(a)} --> ${ts(b)}\n${lines.join("\n")}\n`)
    .join("\n");
}
