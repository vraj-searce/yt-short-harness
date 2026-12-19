// Media for image, video and footage scenes: where the pixels are, how big they are, and (for moving
// pictures) one file per frame with its time, so the engine can show any moment exactly.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { ASSETS, SHORTS, run, readJSON } from "./lib.mjs";

const fileUrl = (p) => "file://" + path.resolve(p).split(path.sep).map(encodeURIComponent).join("/").replace(/^file:\/\/%2F/, "file:///");

export function resolveAsset(src) {
  if (!src) return null;
  if (fs.existsSync(src)) return path.resolve(src);
  const p = path.join(ASSETS, src);
  return fs.existsSync(p) ? p : null;
}

async function dimensions(file) {
  if (/\.svg$/i.test(file)) {
    const text = fs.readFileSync(file, "utf8");
    const vb = text.match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/);
    if (vb) return { w: +vb[1], h: +vb[2] };
    const w = text.match(/width="([\d.]+)/), h = text.match(/height="([\d.]+)/);
    return w && h ? { w: +w[1], h: +h[1] } : { w: 1600, h: 900 };
  }
  const out = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]);
  const [w, h] = out.trim().split(",").map(Number);
  return { w, h };
}

/** Per-scene media index for the engine, keyed by scene number. */
export async function prepareMedia(story) {
  const meta = fs.existsSync(path.join(ASSETS, "assets.json")) ? readJSON(path.join(ASSETS, "assets.json")) : {};
  const media = {};
  for (const [i, s] of story.scenes.entries()) {
    if (s.type === "image") {
      const file = resolveAsset(s.src);
      const { w, h } = await dimensions(file);
      media[i] = { kind: "image", url: fileUrl(file), w, h, regions: meta[s.src]?.regions };
    } else if (s.type === "video") {
      const file = resolveAsset(s.src);
      const stat = fs.statSync(file);
      const fps = 30;
      const [a, b] = s.trim || [0, (s.duration || 6) * (s.speed || 1) + 0.5];
      const key = crypto.createHash("sha1").update(`${file}|${stat.mtimeMs}|${a}|${b}|${fps}`).digest("hex").slice(0, 12);
      const dir = path.join(SHORTS, ".cache", key);
      if (!fs.existsSync(path.join(dir, "done"))) {
        fs.mkdirSync(dir, { recursive: true });
        await run("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(a), "-to", String(b), "-i", file, "-vf", `fps=${fps}`, "-q:v", "2", path.join(dir, "%05d.jpg")]);
        fs.writeFileSync(path.join(dir, "done"), "");
      }
      const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jpg")).sort();
      const { w, h } = await dimensions(path.join(dir, files[0]));
      media[i] = { kind: "frames", dir: fileUrl(dir) + "/", w, h, frames: files.map((f, k) => [a + k / fps, f]), regions: meta[s.src]?.regions };
    } else if (s.type === "footage") {
      // A recording from the app recorder (../v2/record.mjs): JPEG frames plus meta.json with each frame's time.
      const m = readJSON(path.join(s.dir, "meta.json"));
      media[i] = { kind: "frames", dir: fileUrl(s.dir) + "/", w: 1280, h: 720, frames: m.frames.map((f) => [f.t, f.file]), regions: m.regions };
    }
  }
  return media;
}

export const assetUrl = (src) => { const f = resolveAsset(src); return f ? fileUrl(f) : src; };
