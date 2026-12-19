# Making a Short here (instructions for AI agents)

This folder turns a system-design topic into a narrated YouTube Short for Whiteboard Studio. When the user asks
you to "make a short on X", do the following. `README.md` explains how it all works; `./make-short --help` lists
every option.

## 1. Before you run

The output goes to `shorts/<slug>/`, where `<slug>` is the topic in lower case with hyphens ("Bloom filters" →
`shorts/bloom-filters/`). **If that folder already exists, running the topic again overwrites its storyboard,
video and report.** Ask the user which they want:

- a new version beside it: add `--name <slug>-2`;
- the existing script rendered again: `./make-short --storyboard shorts/<slug>/storyboard.json`;
- the old one replaced: move it to the Trash first, after they say yes (`mv shorts/<slug> ~/.Trash/short-<slug>`).

## 2. Run it

```bash
./make-short "X"
```

Run it from this folder. One command writes the script (including a first-time-viewer review of stills),
narrates it, renders it and checks it, and it takes 20–30 minutes. Give it a long timeout or run it in the
background, and wait for it to finish. Don't stop it, and don't start a second run for the same topic.

- **Codex:** run it outside your sandbox. It needs the network for the planner and ElevenLabs, and it starts
  sandboxes of its own (`codex exec`, the browser). Ask for escalated permissions on the first try. The harness
  prints a warning if it starts inside a sandbox.
- **Model:** the script is written by the model this chat is running on, which the harness detects. Pass
  `--model <name>` only if the user names one (`opus-5.5`, `gpt-6.2-astra`; `./make-short --models` lists them).
  `./make-short --which-planner` shows the choice without running anything. The run prints it on a line starting
  `· planner:`; mention it in your report.
- **A/B or graphics-heavy:** `--engine both` also renders the same script with HyperFrames into
  `shorts/<slug>-hf/` (check that folder too before running); `--engine hyperframes` renders only that one.
  Use them only when the user asks for HyperFrames, an A/B pair or a more graphic version.
- **Pace:** the short plays at `brand.json` → `pace` (1.375). Pass `--pace` only if the user asks for a speed.
- **If it stops** because ffmpeg, Playwright or something else is missing, tell the user what the message says.
  Don't install anything without asking.

## 3. Check it before you say it's ready

- **`shorts/<slug>/report.json`:**
  - `warnings`, `layoutIssues` and `jumps` should all be empty;
  - `duration` should be under 59 (it is the paced length);
  - `audio.lufs` should be about -14;
  - `heard.missing` should be empty. It lists any scripted word the speech-to-text check didn't hear. `heard.by`
    says who listened (ElevenLabs Scribe, or Whisper without a key). If `heard` is absent or holds an `error`, the
    listening check didn't run. Say so; don't count it as passed.
  - for `-hf`, `layoutIssues` also holds what `hyperframes check` still found about overflow, overlap or captions.
- **`contact-sheet.jpg`:** one frame per scene, near its end. Check that labels are readable, nothing is cut off
  or overlapping, and the numbers on screen match the narration. To see every step, run `--stills` (below).
- **`storyboard.json`:** read the narration (`say` and `ask` lines). Every claim must be accurate, and each idea
  should build from the need it solves, for a learner meeting it for the first time.

## 4. Report

Give the path to `shorts/<slug>/<slug>.mp4` and its length, the check results, the planner and model, the
contents of `upload.txt` (title, description, hashtags) and anything that looked wrong, with how you'd fix it.

## When the user wants to see the script first, or a check fails

```bash
./make-short "X" --plan-only                                     # write shorts/<slug>/storyboard.json only
./make-short --storyboard shorts/<slug>/storyboard.json --check    # after editing: re-check facts and length
./make-short --storyboard shorts/<slug>/storyboard.json --review   # first-time-viewer pass (again) on stills
./make-short --storyboard shorts/<slug>/storyboard.json --stills   # a frame per scene, question and step
./make-short --storyboard shorts/<slug>/storyboard.json            # render it
```

- **`--stills`** writes `shorts/<slug>/stills/*.png` and `stills/sheet.jpg`. It makes no video or report.
- **Over 59 s narrated:** the render refuses. Run `--check` to trim it, or cut words in `storyboard.json`.
- **A word in `heard.missing`, or a fact or label that's wrong:** fix the line in `storyboard.json`, then render
  again.
- **Planning failed:** the run prints where the last storyboard that passed is. Fix it, then use `--check` or
  render it with `--storyboard`.
- **Rendering failed after planning:** the storyboard is saved. Render it with `--storyboard`; narration already
  made is reused.
- **`--draft`** (30 fps, fast encode, for checking motion) writes the same `<slug>.mp4` and `report.json` as a
  full render. Render again without `--draft` before you report, or draft with `--name <slug>-draft`.

## Rules

- **Never** use `--scale 2` (4K) unless the user asks for it.
- **ElevenLabs credits:** every narration line not yet in `shorts/.cache/voice/` is paid for, whichever step makes
  it: planning (including `--plan-only` and its length checks), `--check`, `--review`, `--stills` or the render.
  Changing one line also re-narrates its neighbours. Re-rendering an unchanged storyboard costs nothing. Don't
  re-plan a topic that already has a good storyboard.
- Never print or copy `.env`, API keys or `~/.codex/auth.json`.
- Change content in `storyboard.json`. Don't edit `src/`, `engine/`, `brand/` or `brand.json` unless the user asks.
  `brand/TEMPLATE.md` is the agreed look (frame, type, colour meanings) for both engines; check stills against it.
- If you do change `src/` or `engine/`, run `npm test` (free: no planner, no ElevenLabs, about 10 s) before rendering.
- Don't delete or overwrite anything in `shorts/` without asking (see "Before you run").
