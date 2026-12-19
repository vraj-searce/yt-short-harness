// Importing a storyboard that doesn't pass must not replace the saved one it would be written over.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";

const root = new URL("..", import.meta.url).pathname;
const slug = `zz-import-test-${process.pid}`;
const saved = path.join(root, "shorts", slug, "storyboard.json");
const good = JSON.parse(fs.readFileSync(path.join(root, "examples", "caching.storyboard.json"), "utf8"));

test("an invalid import leaves the last good storyboard in place", () => {
  fs.mkdirSync(path.dirname(saved), { recursive: true });
  fs.writeFileSync(saved, JSON.stringify({ ...good, topic: slug }, null, 2));
  const before = fs.readFileSync(saved, "utf8");
  const bad = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shorts-import-")), "bad.json");
  fs.writeFileSync(bad, JSON.stringify({ title: "Bad", topic: slug, scenes: [] }));
  for (const extra of [[], ["--plan-only"]]) {
    const r = spawnSync("node", [path.join(root, "src", "cli.mjs"), "--storyboard", bad, ...extra], { cwd: root, encoding: "utf8" });
    assert.notEqual(r.status, 0, `${extra.join(" ")} should fail: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /nothing was saved/);
    assert.equal(fs.readFileSync(saved, "utf8"), before);
  }
});

test.after(() => fs.rmSync(path.dirname(saved), { recursive: true, force: true }));
