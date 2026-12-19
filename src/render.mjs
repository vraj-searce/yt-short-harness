// Steps the engine through time and pipes each frame to ffmpeg. Also renders single stills for checking.
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { ENGINE, playwright, log } from "./lib.mjs";
import { soundtrack } from "./audio.mjs";

async function openEngine(story, scale) {
  const { chromium } = playwright();
  const browser = await chromium.launch({ args: ["--allow-file-access-from-files", "--force-color-profile=srgb"] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: scale });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript((s) => { window.STORY = s; }, story);
  await page.goto("file://" + path.join(ENGINE, "index.html"));
  const ready = await page.evaluate(() => window.ready);
  if (errors.length) throw new Error("engine error: " + errors.join("\n"));
  return { browser, page, errors, issues: ready.issues, facts: ready.facts || [], cues: ready.cues || [] };
}

/** What the visual stages compute from a storyboard (who owns which keys, how many moved), per scene and step. */
export async function facts(story) {
  const { browser, facts } = await openEngine(story, 1);
  await browser.close();
  return facts;
}

/** Render stills at the given times (seconds) into dir; returns their paths. */
export async function stills(story, times, dir, { scale = 1 } = {}) {
  const { browser, page, issues } = await openEngine(story, scale);
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  for (const t of times) {
    await page.evaluate((t) => window.renderAt(t), t);
    const f = path.join(dir, `t${t.toFixed(2)}.png`);
    await page.screenshot({ path: f });
    files.push(f);
  }
  await browser.close();
  return { files, issues };
}

/**
 * Render the whole short to an MP4 (H.264, yuv420p, faststart, AAC sound): what YouTube wants.
 * voice: the narration from voice.mjs (Map id → line); sound: brand.json's "sound" settings; silent: no sound track.
 */
export async function render(story, out, { fps = 60, scale = 1, draft = false, voice = null, sound = {}, silent = false } = {}) {
  const { browser, page, errors, issues, cues } = await openEngine(story, scale);
  let audio = null, mixed = null;
  try {
    if (!silent && (story.narrated || sound.effects !== false || sound.music)) {
      audio = out.replace(/\.mp4$/, "") + ".audio.wav";
      mixed = await soundtrack(story, cues, voice, audio, sound);
      log(`sound: ${mixed.lines} narration line${mixed.lines === 1 ? "" : "s"}, ${mixed.sounds} effects${mixed.music ? ", music" : ""}`);
    }
    // into a side file first, so a failed render leaves the last good video in place
    const part = out.replace(/\.mp4$/, ".part.mp4");
    try {
      await encode(story, part, page, { fps, scale, draft, audio });
      fs.renameSync(part, out);
    } finally {
      fs.rmSync(part, { force: true });
    }
  } finally {
    await browser.close();
    if (audio) fs.rmSync(audio, { force: true });
  }
  if (errors.length) throw new Error("engine error during render: " + errors.join("\n"));
  return { issues, sound: mixed };
}

/** A frame's screenshot; a stalled one (the machine was busy or asleep) is taken again: frames depend only on t. */
async function shot(page, tries = 3) {
  for (let k = 1; ; k++) {
    try {
      return await page.screenshot({ type: "png", timeout: 30000 * k });
    } catch (e) {
      if (k >= tries || e.name !== "TimeoutError") throw e;
      log(`a frame's screenshot stalled; taking it again (${k} of ${tries - 1})`);
    }
  }
}

/** Step the page through every frame and pipe the frames (and the sound track, if any) into ffmpeg. */
async function encode(story, out, page, { fps, scale, draft, audio }) {
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "-",
    ...(audio ? ["-i", audio] : []),
    // tag the frames too: without it the file says bt709 colour space but "unknown" primaries and transfer
    "-vf", "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709",
    "-c:v", "libx264", "-preset", draft ? "veryfast" : "slow", "-crf", draft ? "23" : scale > 1 ? "18" : "17",
    "-pix_fmt", "yuv420p", "-profile:v", "high", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
    ...(audio ? ["-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k", "-shortest"] : []),
    "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
  // At pace k each output frame steps the timeline k/fps: the same picture, played k times faster.
  const k = story.pace || 1;
  const n = Math.ceil((story.duration / k) * fps);
  const started = Date.now();
  for (let f = 0; f < n; f++) {
    await page.evaluate((t) => window.renderAt(t), Math.min(story.duration, (f / fps) * k));
    const png = await shot(page);
    if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
    if (f % (fps * 5) === 0 && f) {
      const el = (Date.now() - started) / 1000;
      log(`rendered ${(f / fps).toFixed(0)} of ${(story.duration / k).toFixed(0)} s · ~${Math.round((el / f) * (n - f))} s to go`);
    }
  }
  ff.stdin.end();
  const code = await new Promise((r) => ff.on("close", r));
  if (code !== 0) throw new Error(`ffmpeg exited ${code} while encoding ${out}`);
}
