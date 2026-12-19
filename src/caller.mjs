// Who ran the harness: Claude Code or Codex (if either), and the model that session is on now, so the planner can
// follow it. Each session's own log on this machine says which model it's using; nothing leaves the machine.
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";

const MODEL = /^[A-Za-z0-9][\w.:\/@\[\]-]{0,99}$/; // a model name, never something a CLI would read as a flag
const ID = /^[\w-]{8,100}$/;

/** { cli: "claude" | "codex", model?: string } for the assistant that started this run, else null. */
export function caller(env = process.env) {
  const logs = { claude: env.CLAUDECODE ? claudeLog(env) : null, codex: env.CODEX_THREAD_ID ? codexLog(env) : null };
  const claude = !!env.CLAUDECODE, codex = !!env.CODEX_THREAD_ID;
  // both set: one of them was started from the other; the nearer one ran this, else the one whose log moved last
  const cli = claude && codex ? nearest() || fresher(logs) : claude ? "claude" : codex ? "codex" : null;
  if (!cli || !logs[cli]) return cli ? { cli } : null;
  const model = cli === "claude"
    ? newest(logs.claude, '"model"', (o) => (o.type === "assistant" && !o.isSidechain ? o.message?.model : null))
    : newest(logs.codex, '"turn_context"', (o) => (o.type === "turn_context" ? o.payload?.model : null));
  return model ? { cli, model } : { cli };
}

/** What the CLI falls back to with no --model, for saying so. */
export function defaultModel(cli, env = process.env) {
  if (cli === "claude") return env.ANTHROPIC_MODEL ? `${env.ANTHROPIC_MODEL} (ANTHROPIC_MODEL)` : "Claude Code's default model";
  try {
    const toml = fs.readFileSync(path.join(env.CODEX_HOME || path.join(os.homedir(), ".codex"), "config.toml"), "utf8");
    const top = toml.split(/^\s*\[/m)[0]; // keys before the first [table]
    const m = top.match(/^\s*model\s*=\s*"([^"]+)"/m);
    if (m) return `${m[1]} (Codex's config.toml)`;
  } catch {}
  return "Codex's default model";
}

// Claude Code: ~/.claude/projects/<project>/<session id>.jsonl; the newest main-thread reply names its model.
function claudeLog(env) {
  const id = env.CLAUDE_CODE_SESSION_ID;
  if (!id || !ID.test(id)) return null;
  const root = path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch { return null; }
  for (const d of dirs) {
    const file = path.join(root, d, `${id}.jsonl`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

// Codex: ~/.codex/sessions/<y>/<m>/<d>/rollout-<time>-<thread id>.jsonl; the newest turn_context names its model.
function codexLog(env) {
  const id = env.CODEX_THREAD_ID;
  if (!id || !ID.test(id)) return null;
  const root = path.join(env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
  const down = (d) => { try { return fs.readdirSync(d).sort().reverse(); } catch { return []; } };
  for (const y of down(root)) for (const m of down(path.join(root, y))) for (const d of down(path.join(root, y, m))) {
    const name = down(path.join(root, y, m, d)).find((n) => n.endsWith(`-${id}.jsonl`));
    if (name) return path.join(root, y, m, d, name);
  }
  return null;
}

/** The last line of a JSONL log (read from the end) that `pick` gets a model name from. */
function newest(file, needle, pick) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    for (let span = 1 << 20; ; span *= 4) {
      const start = Math.max(0, size - span);
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      const lines = buf.toString("utf8").split("\n");
      if (start > 0) lines.shift(); // cut mid-line
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].includes(needle)) continue;
        let o;
        try { o = JSON.parse(lines[i]); } catch { continue; }
        const m = pick(o);
        if (typeof m === "string" && MODEL.test(m)) return m;
      }
      if (start === 0) return null;
    }
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Walk up the process tree to the nearest claude or codex (…/claude, or a versioned …/claude/versions/2.1.3). */
function nearest() {
  let pid = process.ppid;
  for (let i = 0; i < 40 && pid > 1; i++) {
    const r = spawnSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8" });
    const m = (r.stdout || "").trim().match(/^(\d+)\s+(.+)$/);
    if (!m) return null;
    const exe = m[2].toLowerCase();
    for (const name of ["claude", "codex"]) if (path.basename(exe) === name || exe.includes(`/${name}/versions/`)) return name;
    pid = Number(m[1]);
  }
  return null;
}

/** The CLI whose session log was written last: the one running this has just logged the command. */
function fresher(logs) {
  const t = (f) => { try { return f ? fs.statSync(f).mtimeMs : -1; } catch { return -1; } };
  const a = t(logs.claude), b = t(logs.codex);
  return a < 0 && b < 0 ? null : a >= b ? "claude" : "codex";
}
