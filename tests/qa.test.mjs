// The jump check must see a hard cut: it once read ffmpeg's stdout, where showinfo never writes, and found none.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { jumps } from "../src/qa.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shorts-qa-"));
const clip = (name, second) => {
  const f = path.join(dir, name);
  const r = spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:r=30:d=1",
    "-f", "lavfi", "-i", `color=c=${second}:s=320x240:r=30:d=1`, "-filter_complex", "[0][1]concat=n=2:v=1", f]);
  assert.equal(r.status, 0, String(r.stderr));
  return f;
};

test("a hard cut at 1 s, inside a scene, is reported", async () => {
  const found = await jumps(clip("cut.mp4", "white"), { scenes: [{ start: 0 }] });
  assert.equal(found.length, 1);
  assert.ok(Math.abs(found[0] - 1) < 0.05, `found ${found}`);
});

test("a cut at a scene change is fine", async () => {
  assert.deepEqual(await jumps(clip("cut2.mp4", "white"), { scenes: [{ start: 0 }, { start: 1 }] }), []);
});

test("a clip with no cut reports none", async () => {
  assert.deepEqual(await jumps(clip("still.mp4", "black"), { scenes: [{ start: 0 }] }), []);
});

test("a file ffmpeg can't read is reported as not checked, not as no jumps", async () => {
  const bad = path.join(dir, "bad.mp4");
  fs.writeFileSync(bad, "not a video");
  assert.equal(await jumps(bad, { scenes: [{ start: 0 }] }), null);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
