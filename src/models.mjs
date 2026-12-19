// --model: the model to plan with, by name. The name says which CLI runs it: Claude's (claude-…, opus, sonnet…) go
// to Claude Code, the rest to Codex. Short forms are expanded: "opus 5.5" → claude-opus-5-5, "gpt-6.3" →
// gpt-6.3-astra when that's the only Codex model it can mean.
import fs from "fs";
import os from "os";
import path from "path";

const SAFE = /^[A-Za-z0-9][\w.:\/@\[\]-]{0,99}$/; // a model name, never something a CLI would read as a flag

/** The models Codex offers, as it last fetched them (~/.codex/models_cache.json), in its own order. */
export function codexModels(env = process.env) {
  try {
    const file = path.join(env.CODEX_HOME || path.join(os.homedir(), ".codex"), "models_cache.json");
    const { models = [] } = JSON.parse(fs.readFileSync(file, "utf8"));
    return models
      .filter((m) => typeof m.slug === "string" && m.visibility !== "hide")
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
      .map((m) => m.slug);
  } catch {
    return [];
  }
}

export function modelChoices(env = process.env) {
  const codex = codexModels(env);
  return [
    "Claude (claude -p): opus, sonnet, haiku or fable for the newest of each; a version such as opus-5.5 or",
    "  sonnet-5.5; or a full name such as claude-opus-5-5.",
    `Codex (codex exec): ${codex.length ? codex.join(", ") : "the models in Codex's model picker"}.`,
  ].join("\n");
}

/** A model name as typed → { cli: "claude" | "codex", model }; throws with the choices if it can't tell. */
export function resolveModel(name, env = process.env) {
  const typed = String(name ?? "").trim();
  const n = typed.toLowerCase().replace(/\s+/g, "-");
  let cli, model;
  // opus, opus-5.5, opus-5-5, opus-4-1-20250805, claude-opus-5-5 …
  const claude = n.match(/^(?:claude-)?(fable|opus|sonnet|haiku)(?:-?(\d{1,2})(?:[.-](\d{1,2}))?(?:-(\d{8}))?)?$/);
  if (claude) {
    const [, family, major, minor, date] = claude;
    cli = "claude";
    // bare "opus": Claude Code's newest opus
    model = major ? `claude-${family}-${major}${minor ? `-${minor}` : ""}${date ? `-${date}` : ""}` : family;
  } else if (/^claude-[a-z0-9]/.test(n)) {
    [cli, model] = ["claude", n.replace(/\./g, "-")];
  } else {
    const list = codexModels(env);
    const hits = list.includes(n) ? [n] : list.filter((s) => s.startsWith(`${n}-`));
    if (hits.length === 1) [cli, model] = ["codex", hits[0]];
    else if (hits.length > 1) throw new Error(`"${typed}" could be ${hits.join(" or ")}: say which.`);
    else if (/^(gpt-\d|o\d|codex-[a-z])/.test(n)) [cli, model] = ["codex", n]; // newer than Codex's cached list
    else throw new Error(`I don't know the model "${typed}". Choose one of:\n${modelChoices(env)}`);
  }
  if (!SAFE.test(model)) throw new Error(`"${typed}" isn't a model name.`);
  return { cli, model };
}
