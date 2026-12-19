// Scene durations must be real, positive numbers: a negative one gave a −1 s timeline, a typo gave NaN.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { validate, usePace, schedule } from "../src/storyboard.mjs";

usePace(JSON.parse(fs.readFileSync(new URL("../brand.json", import.meta.url))).pace ?? 1);
const example = (name) => JSON.parse(fs.readFileSync(new URL(`../examples/${name}.storyboard.json`, import.meta.url)));
const durationErrors = (sb) => validate(sb).filter((e) => e.includes('"duration"'));

test("the bundled examples pass", () => {
  for (const name of ["caching", "consistent-hashing", "message-queues"]) assert.deepEqual(validate(example(name)), [], name);
});

for (const bad of [-1, 0, "5s", "abc", 120, true]) {
  test(`duration ${JSON.stringify(bad)} is refused`, () => {
    const sb = example("caching");
    sb.scenes[0].duration = bad;
    assert.equal(durationErrors(sb).length, 1);
  });
}

test("a sensible duration, or none, is accepted", () => {
  const sb = example("caching");
  sb.scenes[0].duration = 4.5;
  assert.deepEqual(durationErrors(sb), []);
  delete sb.scenes[0].duration;
  assert.deepEqual(durationErrors(sb), []);
});

test("an accepted storyboard schedules to a finite, positive length", () => {
  const story = schedule(example("caching"));
  assert.ok(Number.isFinite(story.duration) && story.duration > 0, `duration ${story.duration}`);
});
