// Shared helpers: paths, Playwright, slugs, running tools.
import fs from "fs";
import os from "os";
import path from "path";
import { spawn, spawnSync } from "child_process";
import { createRequire } from "module";
import { fileURLToPath } from "url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENGINE = path.join(ROOT, "engine");
export const ASSETS = path.join(ROOT, "assets");
export const SHORTS = path.join(ROOT, "shorts");

/**
 * Playwright from a local install, PLAYWRIGHT_PATH, or the npx cache (where it lives on this Mac). The first one
 * whose Chromium is downloaded wins: an `npm install` can bring a newer Playwright than the browsers on disk.
 */
export function playwright() {
  const require = createRequire(import.meta.url);
  const tries = [];
  if (process.env.PLAYWRIGHT_PATH) tries.push(process.env.PLAYWRIGHT_PATH);
  tries.push("playwright");
  const npx = path.join(os.homedir(), ".npm", "_npx");
  if (fs.existsSync(npx)) {
    for (const dir of fs.readdirSync(npx)) tries.push(path.join(npx, dir, "node_modules", "playwright"));
  }
  let first;
  for (const p of tries) {
    let pw;
    try {
      pw = require(p);
    } catch {
      continue;
    }
    first ??= pw;
    try {
      if (fs.existsSync(pw.chromium.executablePath())) return pw;
    } catch {
      /* next */
    }
  }
  if (first) return first; // its launch error says how to download the browser
  throw new Error("Playwright not found. Run `npm install` in shorts-harness (or set PLAYWRIGHT_PATH).");
}

export function slugify(s) {
  return String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "short";
}

export function need(cmd) {
  const r = spawnSync("which", [cmd]);
  if (r.status !== 0) throw new Error(`${cmd} is not installed or not on PATH.`);
}

/**
 * Run a command; resolves with its stdout (with `stderr: true`, its stderr: where ffmpeg writes filter logs such as
 * showinfo). With anyExit, a non-zero exit still resolves (spawn errors still reject).
 */
export function run(cmd, args, { input, cwd, env, anyExit = false, stderr = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 || anyExit ? resolve(stderr ? err : out) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-2000)}`))));
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

export const log = (...a) => console.log("·", ...a);
export const readJSON = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
/** Written to a side file and renamed into place, so an interrupted write never leaves half a file. */
export const writeJSON = (f, v) => {
  const tmp = `${f}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n");
    fs.renameSync(tmp, f);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
};
