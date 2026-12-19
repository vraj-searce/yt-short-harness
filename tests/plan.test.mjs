// The final words are fact-checked: a first-viewer review that only rewords a line ("2 orders" → "6 orders") used to
// skip the check, because the stages hadn't changed. A fake planner stands in for Claude/Codex: nothing is paid for.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import { plan, fit, usePlannerForTests } from "../src/plan.mjs";
import { usePace } from "../src/storyboard.mjs";

usePace(JSON.parse(fs.readFileSync(new URL("../brand.json", import.meta.url))).pace ?? 1);
const draft = JSON.parse(fs.readFileSync(new URL("../examples/message-queues.storyboard.json", import.meta.url)));
const K = 4; // "This queue holds only four.": a scene-level line
const reworded = (sb, text) => { const x = structuredClone(sb); x.scenes[K].say = text; return x; };

function fake({ onCheck, onTrim } = {}) {
  const calls = [];
  usePlannerForTests(async (prompt) => {
    const sb = JSON.parse(prompt.match(/## Your storyboard\n\n(.*)\n/)?.[1] ?? "null") || draft;
    if (prompt.includes("Now watch it as a first-time viewer")) { calls.push("review"); return { notes: ["reworded"], storyboard: reworded(sb, "This queue holds six.") }; }
    if (prompt.includes("Check every line")) { calls.push("check"); return onCheck ? onCheck(prompt) : draft; }
    if (prompt.includes("It's too long")) { calls.push("trim"); return onTrim(sb); }
    calls.push("draft");
    return draft;
  });
  return calls;
}
const facts = async () => [{ scene: K, step: 0, text: "4 places, 3 taken" }];
const review = async () => ({ dir: os.tmpdir(), frames: [] });

test("a review that only rewords a line is fact-checked again", async () => {
  let checked = null;
  const calls = fake({ onCheck: (p) => { checked = p; return reworded(draft, "This queue holds only four."); } });
  const sb = await plan("message queues", { facts, review });
  assert.deepEqual(calls, ["draft", "check", "review", "check"]);
  assert.match(checked, /This queue holds six\./, "the reworded line reached the last check");
  assert.equal(sb.scenes[K].say, "This queue holds only four.");
});

test("a review that changes nothing (keys reordered, no topic) isn't checked again", async () => {
  const calls = fake();
  usePlannerForTests(async (prompt) => {
    if (prompt.includes("Now watch it as a first-time viewer")) {
      calls.push("review");
      const { topic, ...rest } = JSON.parse(prompt.match(/## Your storyboard\n\n(.*)\n/)[1]);
      return { notes: ["nothing confused me"], storyboard: Object.fromEntries(Object.entries(rest).reverse()) };
    }
    if (prompt.includes("Check every line")) { calls.push("check"); return draft; }
    calls.push("draft");
    return draft;
  });
  await plan("message queues", { facts, review });
  assert.deepEqual(calls, ["draft", "check", "review"]);
});

test("trimmed words are fact-checked, then measured again", async () => {
  const calls = fake({ onTrim: (sb) => reworded(sb, "It holds six."), onCheck: () => reworded(draft, "It holds four.") });
  let n = 0;
  const measure = async () => (n++ === 0 ? { seconds: 61, over: 2 } : { seconds: 55, over: 0 });
  const sb = await fit("message queues", draft, { facts, measure });
  assert.deepEqual(calls, ["trim", "check"]);
  assert.equal(n, 3, "measured before the trim, after it, and after the last check");
  assert.equal(sb.scenes[K].say, "It holds four.");
});

test("a short that needs no trim isn't checked again", async () => {
  const calls = fake();
  await fit("message queues", draft, { facts, measure: async () => ({ seconds: 50, over: 0 }) });
  assert.deepEqual(calls, []);
});

test.after(() => usePlannerForTests(null));
