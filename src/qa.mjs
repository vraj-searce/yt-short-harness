// Checks a finished short: length, sudden jumps between frames, layout problems, and a contact sheet
// (one frame from each scene) to look at before uploading.
import path from "path";
import { run } from "./lib.mjs";
import { loudness } from "./audio.mjs";

/** Times where one frame differs sharply from the last, other than at scene changes (where that's fine). */
export async function jumps(mp4, story) {
  // showinfo logs to stderr, so read that (stdout is empty with -f null)
  const out = await run("ffmpeg", ["-hide_banner", "-i", mp4, "-vf", "select='gt(scene,0.18)',showinfo", "-f", "null", "-"], { stderr: true }).catch(() => null);
  if (out === null) return null; // ffmpeg failed: qa() says the check didn't run, rather than "no jumps"
  const times = [...String(out).matchAll(/pts_time:([0-9.]+)/g)].map((m) => +m[1]);
  const bounds = story.scenes.map((s) => s.start);
  return times.filter((t) => !bounds.some((b) => Math.abs(t - b) < 0.6));
}

export async function contactSheet(mp4, story, out) {
  // Each scene, late enough that its text is in and before it leaves.
  const times = story.scenes.map((s) => +(s.start + Math.max(0.8, s.duration - 0.7)).toFixed(2));
  const inputs = times.flatMap((t) => ["-ss", String(t), "-i", mp4]);
  const cols = Math.min(5, times.length), rows = Math.ceil(times.length / cols);
  const tiles = times.map((_, i) => `[${i}:v]scale=324:576,setsar=1[v${i}]`);
  const layout = times.map((_, i) => `${(i % cols) * 324}_${Math.floor(i / cols) * 576}`).join("|");
  const graph = times.length > 1
    ? `${tiles.join(";")};${times.map((_, i) => `[v${i}]`).join("")}xstack=inputs=${times.length}:layout=${layout}:fill=black`
    : `${tiles[0].replace("[v0]", "")}`;
  await run("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-frames:v", "1", "-filter_complex", graph, "-q:v", "3", out]);
  return { out, rows, cols, times };
}

/** One image with the given stills side by side, four to a row. */
export async function sheet(files, out) {
  const cols = Math.min(4, files.length);
  const tiles = files.map((_, i) => `[${i}:v]scale=432:768,setsar=1[v${i}]`);
  const layout = files.map((_, i) => `${(i % cols) * 432}_${Math.floor(i / cols) * 768}`).join("|");
  const graph = `${tiles.join(";")};${files.map((_, i) => `[v${i}]`).join("")}xstack=inputs=${files.length}:layout=${layout}:fill=black`;
  await run("ffmpeg", ["-y", "-loglevel", "error", ...files.flatMap((f) => ["-i", f]), "-frames:v", "1", "-filter_complex", graph, "-q:v", "3", out]);
  return out;
}

export async function probe(mp4) {
  const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate", "-of", "json", mp4]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.width);
  return { duration: +j.format.duration, width: v.width, height: v.height, fps: v.r_frame_rate, hasAudio: j.streams.some((s) => s.codec_type === "audio") };
}

export async function qa(mp4, story, issues, dir) {
  const report = { file: path.basename(mp4), ...(await probe(mp4)), layoutIssues: issues, jumps: await jumps(mp4, story), warnings: [] };
  if (report.duration > 60) report.warnings.push(`${report.duration.toFixed(1)} s is over 60 s; YouTube may not treat it as a Short`);
  if (report.height / report.width < 1.7) report.warnings.push("not vertical 9:16");
  if (report.jumps === null) report.warnings.push("the check for sudden jumps couldn't run (ffmpeg failed reading the video)");
  else if (report.jumps.length) report.warnings.push(`sudden jumps at ${report.jumps.map((t) => t.toFixed(2)).join(", ")} s: look at those moments`);
  if (issues.length) report.warnings.push(...issues);
  if (report.hasAudio) {
    // YouTube plays everything at about -14 LUFS; quieter sounds weak next to other Shorts, peaks above -1 dB can clip
    report.audio = await loudness(mp4);
    const { lufs, truePeak } = report.audio;
    if (lufs == null || Math.abs(lufs + 14) > 1.5) report.warnings.push(`sound is ${lufs ?? "?"} LUFS; it should be about -14`);
    if (truePeak != null && truePeak > -0.5) report.warnings.push(`sound peaks at ${truePeak} dBFS; it may clip (aim for -1.5)`);
  } else if (story.narrated) report.warnings.push("the short is narrated but the file has no sound");
  report.contactSheet = path.basename((await contactSheet(mp4, story, path.join(dir, "contact-sheet.jpg"))).out);
  return report;
}
