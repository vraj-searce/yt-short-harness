# Shorts harness: topic in, YouTube Short out

```bash
./make-short "Consistent hashing"
```

This makes `shorts/consistent-hashing/`:

| File | What it is |
|---|---|
| `consistent-hashing.mp4` | 1080×1920, 60 fps, H.264, narrated, with sound effects, under 60 s, ready to upload as a Short |
| `consistent-hashing.srt` | captions: the narration, timed to the voice word by word |
| `upload.txt` | title, description and hashtags to paste into YouTube |
| `storyboard.json` | the script: edit it and re-render to change anything |
| `contact-sheet.jpg` | one frame from each scene, to check before uploading |
| `report.json` | the checks: length, format, layout problems, sudden jumps, loudness, every word heard |

With `--engine both`, the same storyboard and narration are also rendered by HyperFrames into
`shorts/consistent-hashing-hf/` (same files, plus `project/`, the HyperFrames composition), for an A/B pair
(below).

It takes 5–10 minutes to write, check, time and review the storyboard and about 15 minutes to render at 60 fps
(`--draft` is about 7; `--scale 2` is longer).

## How it works

1. **Plan.** `src/plan.mjs` sends the brief in `src/prompt.md` to the planner, the Codex or Claude Code CLI you
   already use (below), headless, with no saved session and the storyboard's JSON Schema. The brief teaches:
   - start from the need, picture first and name second, one running example followed throughout;
   - ask, then reveal: one to three questions for the viewer just before the step that answers them;
   - narration: a `say` line for every step and scene, written for the ear, 95–120 words in all;
   - the story shape, the voice and product facts from `brand.json`, and the graphics in `assets/`.

   The answer is checked (`validate()` and `styleNotes()` in `src/storyboard.mjs`). If something's wrong, such as a
   line with symbols the voice would stumble on, a packet sent between parts that aren't connected, a file that
   doesn't exist, or too many words, the planner gets the list of problems and tries again. Then three more passes:
   - **Facts.** The engine replays the visual scenes and reports what they compute: who owns which keys and what
     share of the ring, how many keys moved, how many requests got through a bucket, how many jobs a full queue
     dropped. The planner corrects any line, spoken or shown, that those numbers contradict or overstate. Only words may
     change; if the stages change too, it checks again.
   - **Length.** Every line is synthesized (below) and the short is timed to the real voice, then divided by the pace
     (below). If it still runs over 59 s the planner cuts words where it loses least.
   - **First viewer.** The harness renders a still of every question and every step, and the planner looks at them in
     order (with what's said over each) as a first-time viewer would, notes every moment that would lose one (a term
     before it's explained, words that describe something the picture doesn't show, an answer before the question)
     and fixes them. Its notes are printed. Facts and length are checked again afterwards.
2. **Narrate.** `src/voice.mjs` reads every line with ElevenLabs (or, without a key, Microsoft Edge's neural voices
   through `tools/edge_speak.py`, and the Mac's own speech engine if that fails), with the time of every word. Lines are cached in `shorts/.cache/voice/`.
3. **Time.** The voice sets the pace. A visual scene is timed step by step (`timeVisual()`): a question plays, then a
   beat to think, then the step's animation while its answer is spoken; a step lasts until both have finished. The
   first step may start talking while the stage draws itself. The engine only reads these times.
4. **Render.** `engine/` is one HTML page where every frame is a pure function of time. `src/render.mjs` steps it at
   60 fps in headless Chrome and pipes the frames to ffmpeg: no dropped frames, and any resolution. In visual
   scenes, captions show the phrase being said with the current word lit; other scenes show their own short text. Meanwhile `src/audio.mjs` builds the soundtrack: the narration
   where the timing put it, small synthesized sounds on what the picture does (a packet leaving, a key flipping, a
   request turned away), ducked under the voice, normalized to -14 LUFS and muxed in as AAC.
5. **Pace.** The whole short is played `pace` times faster (`brand.json` → `"pace": 1.375`, or `--pace`): the
   renderer samples the timeline `pace` seconds per second and the soundtrack goes through ffmpeg's `atempo`, which
   keeps the voice's pitch. With the voice's own `speed` at 1.2, that is about 1.5× the pace of the first Shorts.
   Captions, the `.srt` and every check use the faster times.
6. **Check.** `src/qa.mjs` measures the file and its loudness, finds sudden jumps between frames (other than at scene
   changes), collects the layout problems the engine reported and builds the contact sheet.

## The voice

The narrator is an ElevenLabs voice. `brand.json` → `narrator`:

```json
{
  "provider": "elevenlabs",
  "voice": "Aravinda C.",
  "model": "eleven_v4_turbo",
  "settings": { "stability": 0.45, "similarity_boost": 0.8, "style": 0.2, "use_speaker_boost": true, "speed": 1.2 },
  "pronounce": { "venv": "V-E-N-V" },
  "fallback": { "provider": "edge", "voice": "en-US-AndrewMultilingualNeural", "rate": "+10%" }
}
```

- **Key.** `ELEVENLABS_API_KEY`, from the environment or `shorts-harness/.env` (mode 600, listed in `.gitignore`;
  never commit or share it). It's never printed.
- **`voice`.** Any voice in the account, by the start of its name ("George", "Alice", "Aravinda C."), or `voiceId`.
  `voice-samples/` (next to this folder) has the same lines read by a few of them, to pick by ear.
- **`model`.** `eleven_v4_turbo` is billed at half a credit per character and sounded the same as `eleven_v4`
  here; `eleven_v4` is the full-price option. The voice itself doesn't change the price.
- **`settings`.** ElevenLabs' own: lower `stability` is more expressive and less even; `style` adds delivery;
  `speed` 1.2 is ElevenLabs' fastest (0.7–1.2); `pace` speeds it up further.
- **Context.** Each line is read with the lines before and after it as context, so it sounds like one person
  talking, not separate clips (`"context": false` turns it off; `eleven_v3` doesn't take it).
- **`pronounce`.** Whole words to say differently from how they're written. Captions still show them as written:
  the URL is said "whiteboard dot V-E-N-V dot in" and captioned whiteboard.venv.in.
- **Timing.** Word times come from ElevenLabs' character alignment. The quiet tail of each line is trimmed from its
  length, so lines follow on naturally.
- **Cache.** Lines are cached in `shorts/.cache/voice/` by voice, model, settings, text and context. Only changed
  lines (and their neighbours, whose context changed) are synthesized again; a line is about 50 characters (25 billed on turbo).
- **Listening check.** After a render, the soundtrack (effects and all) is transcribed with ElevenLabs Scribe (or,
  without a key, Whisper `small.en` on this machine, through `hyperframes transcribe`) and compared with the script.
  Whisper on the sped-up soundtrack misses more words than Scribe does, so treat its "not heard" list as places to
  listen, not as failures; its first run downloads the model and can take several minutes. `report.json` → `heard` has the transcript; a scripted word that didn't come through is
  a warning to listen around it (`"hear": false` turns it off).
- **Without a key**, `fallback` reads it: `"provider": "edge"` is Microsoft Edge's online neural voices through
  `edge-tts` (free, no key, word timings included; `voice` is any name from `edge-tts --list-voices`, `rate` like
  `"+10%"`). If Edge fails, or `fallback` has no provider, the Mac's own speech engine reads it. `fallback` is only
  for a missing key: with a key, a failed request stops the run instead, so a Short never mixes two voices.
  `--free` acts as if there were no key (even if one is stored), so the fallback reads it and Whisper does the
  listening check: free, but the voice is plainer and the check less reliable.
  `"provider": "edge"` in `narrator` itself uses Edge even with a key. The Mac voice is robotic next to both, but
  offline. The premium Mac voices are much better than the defaults: **System Settings → Accessibility → Spoken Content → System voice → Manage Voices… → English
  → Ava (Premium)**. `"on": false` turns narration off (lines are then shown as captions).

`brand.json` → `sound`: `effects` (true), `effectsGain`, and `music`: a file in `assets/` to loop quietly under
everything (ducked under the voice), with `musicGain`. None is included.

## Options

```bash
./make-short "Rate limiting" --plan-only                         # write the storyboard, don't render
./make-short "Rate limiting" --no-review                         # skip the first-viewer pass (faster)
./make-short --storyboard shorts/rate-limiting/storyboard.json   # render after editing it
./make-short --storyboard shorts/rate-limiting/storyboard.json --stills   # a frame per scene, question and step
./make-short --storyboard shorts/rate-limiting/storyboard.json --check    # after editing: check facts and length
./make-short --storyboard shorts/rate-limiting/storyboard.json --review   # after editing: the first-viewer pass
./make-short "Rate limiting" --draft                             # 30 fps, fast encode, for checking motion
./make-short "Rate limiting" --silent                            # no sound track
./make-short "Rate limiting" --scale 2                           # 2160×3840
./make-short "Rate limiting" --engine both                       # A/B: the HTML engine and HyperFrames, one script
./make-short "Rate limiting" --pace 1                            # natural speed (default: brand.json "pace")
./make-short "Rate limiting" --free                              # no ElevenLabs: Edge voice + Whisper listening check (free)
./make-short "Rate limiting" --model opus-5.5                    # plan with Claude Opus 5.5
./make-short "Rate limiting" --model gpt-6.2-astra               # plan with Codex on GPT-6.2-Astra
./make-short --models                                            # the models --model takes
./make-short --which-planner                                     # who would plan, on which model
```

The best loop is to plan, read `storyboard.json`, adjust a line or two, run `--stills`, then render. A storyboard
that runs over 59 s narrated won't render; `--check` has the planner trim it.

### The planner

**Choose the model with `--model`.** Its name says who runs it: Claude's models (`opus`, `sonnet`, `haiku`, `fable`
for the newest of each, a version such as `opus-5.5`, or a full name such as `claude-opus-5-5`) go to Claude Code,
Codex's (`gpt-6.2-astra`, `gpt-6.3`…) to Codex; any other name is refused with the list. A short name is expanded when it can mean only one model
(`gpt-6.3` → `gpt-6.3-astra`); one that could mean two (`gpt-6.2`) is refused with both names. `--models` lists
Codex's models as Codex last fetched them. `--planner claude|codex` picks the CLI on its default model instead.

Without either, the planner follows whoever runs the harness, on the model that session is using now:

- **From Claude Code**, Claude plans (say, on `claude-opus-5-5`).
- **From Codex**, Codex plans (say, on `gpt-6.2-astra`).
- **From a plain terminal**, `brand.json` → `"planner": { "cli": "codex", "effort": "high" }` decides, on that CLI's
  default model (`~/.codex/config.toml`'s, or `ANTHROPIC_MODEL` / Claude Code's).

The session's model comes from its own log on this machine: the newest reply in `~/.claude/projects/*/<session>.jsonl`
(Claude Code sets `CLAUDECODE` and `CLAUDE_CODE_SESSION_ID` for the commands it runs), or the newest turn in
`~/.codex/sessions/…/rollout-…-<thread>.jsonl` (Codex sets `CODEX_THREAD_ID`). Switch models in the session and
the next run follows. If the log isn't found, the CLI's default model plans.

`--planner` alone keeps the session's model only if that CLI is the one running the harness. A `"model"` in
`brand.json` is used only when its CLI plans and no session model or `--model` applies. `"effort"` is Codex's
reasoning effort and applies whenever Codex plans, whoever ran it (at `medium`, drafts kept running too long;
`high` passes); the session's own effort isn't used.
`./make-short --which-planner` says who would plan and on which model, and each run that asks the planner logs it first.

Codex runs commands inside its sandbox, which usually has no network and can't start sandboxes of its own, so the
planner, ElevenLabs and the browser fail there. The harness says so when it starts in one: let Codex run it outside
the sandbox (approve its request to, or use Full access).

- **`codex`**: `codex exec`, read-only sandbox, nothing saved (`--ephemeral`). The harness finds `codex` on your
  PATH, or the one bundled with the Codex extension for VS Code (the newest installed), or `CODEX_BIN`, and uses
  your Codex sign-in. The first-viewer stills are attached as images. OpenAI's structured outputs need every field
  listed, so optional fields are sent as "or null" and the nulls are dropped.
- **`claude`**: `claude -p`, no tools (only Read, for the review's stills), nothing saved.

Either one runs from an empty folder under `shorts/.cache/`, not this one, and without the
ElevenLabs key in its environment.

Codex's read-only sandbox can still *read* any file your account can, including `.env` and `~/.codex/auth.json`;
Claude's planner can't (no tools but Read on the stills). The planner only follows the brief, but the brief
includes the topic and `assets/assets.json`, so keep both to text you wrote. As a backstop, an answer that contains
the ElevenLabs key is refused and nothing is saved.

## Scenes

The storyboard is a list of scenes. The full field list is in `src/prompt.md` ("Visual scenes" and "Other scenes").
The types are:

| Type | Use it for |
|---|---|
| `visual` | **the main tool**: one picture of the mechanism that changes step by step while the narrator explains (below) |
| `hook` | the opening tension, in big kinetic type |
| `title` | a brand title card |
| `text` | a headline, a supporting line and a fact chip |
| `diagram` | a still hand-drawn diagram with pen marks (kept for old storyboards; a `visual` flow does more) |
| `list` | 2–4 points, numbered |
| `compare` | without / with |
| `stat` | one number that counts up |
| `image` | **your own graphic** (PNG, JPG, WebP, SVG): framed or full-screen, with a slow camera, a spotlight (`focus`) and marks |
| `video` | **your own clip** (MP4, MOV, WebM): same as image, plus `trim` and `speed` |
| `footage` | a recording made with the app recorder (`../v2/record.mjs`): real UI at 3× resolution |
| `cta` | the close: brand, one line, the URL |

Every scene has `say`, the narration. In on-screen text, `*words*` are shown in the accent colour and `_words_` get
the drawn underline (use it once per short).

### Visual scenes

A visual scene has a `stage`, the stage's parts and 1–4 `steps`. Each step has `say` (what the narrator says while
it plays), an optional `ask` (a question for the viewer, before it plays) and the actions that change the picture:

```json
{ "type": "visual", "label": "The fix", "headline": "Put servers and keys on one ring", "stage": "ring",
  "servers": [{ "id": "A", "angle": 30 }, { "id": "B", "angle": 150 }, { "id": "C", "angle": 265 }],
  "follow": { "key": 4, "label": "your cart" },
  "steps": [
    { "say": "Each key walks clockwise to the next server.", "do": [{ "type": "assign" }] },
    { "ask": "Add server D. Which keys move?", "say": "Only the slice D takes over. The rest stay put.",
      "do": [{ "type": "add", "id": "D", "angle": 95 }] }
  ] }
```

| Stage | Picture | Actions |
|---|---|---|
| `flow` | parts of a system as icon cards (25 icons in `engine/icons.js`) on a 3×3 grid | `send` packets along an edge (`n`, `back` for a reply, `spread` for round robin; colour: ink = request, accent = good, pen = bad), `state` (hot, down, new, ok), `meter`, `count` badge, `show` a hidden node, `cut` a link |
| `ring` | a hash ring: servers on it, keys on an inner orbit, load bars below | `assign` (keys walk clockwise to their owner), `add` / `remove` a server (only the affected keys move, and the ring counts them), `vnodes` (several points per server; load evens out) |
| `cells` | a keyspace, hash table or bit array, coloured by owner | `fill` (`mod`: key mod N is computed, or explicit `values`; a refill flips the cells that changed owner and counts them), `set` cells' owner or text, `clear` |
| `bars` | amounts to compare, linear or log scale | `set` new values (bars animate) |
| `sequence` | actors and the messages between them, in order | `msg` (request, reply, lost; from = to draws a self-call) |
| `bucket` | a token bucket between clients and an API (rate limiting) | `request` n (each takes a token or is rejected; allowed and rejected are counted), `refill` n (up to the capacity) |
| `queue` | a producer, a bounded queue and 1–3 workers | `push` n (into the back; dropped when full), `work` n (oldest first) |

Every stage also takes `note` (handwritten words beside a part), `mark` (circle, cross, check, glow, underline) and
`readout` (a result in a pill). Actions in a step play in order; `"with": true` starts one together with the one
before it. On a ring or cells stage, `follow` circles and tags one key or cell for the whole scene: the running
example. The facts say where it ends up after every change, so the check pass can hold lines about it to the
truth; a followed ring key sitting beside a server is flagged there (with keys that would work) and in the stills. A step with `ask` shows a "?" and holds the picture while the viewer thinks.

The engine works out what follows from the steps: which keys move when a server joins the ring, which cells change
owner under a new modulus, which packets stop at a server that's down (and get no reply), how many requests a
bucket lets through, how many jobs a full queue drops. The narration never has to state those numbers, and the fact
check (above) catches a line that describes them wrongly. See `examples/consistent-hashing.storyboard.json` (cells, flow, two rings, bars) and
`examples/caching.storyboard.json` (two flows, a sequence and your own poster image), and
`examples/message-queues.storyboard.json` (the agreed look: a drawn hook, arrivals that wait during the question, the
queue stage with a refused pile, the recap as two wide rows, and a closing-card icon).

## The HyperFrames engine (`--engine hyperframes` or `both`)

[HyperFrames](https://www.npmjs.com/package/hyperframes) (HeyGen, Apache-2.0) renders HTML compositions with a
paused GSAP timeline to video. `src/hyperframes.mjs` uses it as a second engine, for graphics-heavy Shorts:

1. The storyboard is planned, checked, narrated and timed exactly as above (one plan for both engines).
2. The planner gets `src/hyperframes-prompt.md` (a motion-designer brief: act out every step, show arrivals,
   the "?" on the part in question, labels not sentences, the brand's colour rules), the storyboard and the timing
   of every step and word, and writes only the picture: CSS, markup and a GSAP timeline, plus sound cues.
3. The harness wraps it in the brand frame (`brand/frame.css`, `brand/TEMPLATE.md`), drawn exactly as the html
   engine draws it: background, brand chip, each scene's label and headline, captions lit word by word, step dots
   and the closing card's brand and URL. It adds the fonts from `assets/fonts/` and the icons from
   `engine/icons.js` as an SVG sprite, runs `hyperframes check`, and sends its errors back for up to three tries.
   An answer with a `<script>`, a URL, a network call or an inline handler is refused and sent back the same way:
   the page runs in headless Chrome, and everything it needs is inline. `--scale` doesn't apply here.
4. `hyperframes render` draws it at the paced length; the same soundtrack builder adds the narration and the cues.

`shorts/<slug>-hf/project/` holds the composition; it is reused while the brief it was written from (storyboard,
timing, brand and `src/hyperframes-prompt.md`) is unchanged, so a re-render asks the planner nothing (delete `project/composition.json` to have it written again). `npm install` brings
`hyperframes` and `gsap`; the first render downloads its Chrome (`npx hyperframes browser ensure`). Its usage telemetry
is turned off on this Mac (`npx hyperframes telemetry disable`, saved in `~/.hyperframes/config.json`).

**A/B.** `--engine both` writes `shorts/<slug>/` and `shorts/<slug>-hf/` from one storyboard and one narration, so
the only difference is the picture. Upload them as two separate Shorts a few days apart (or with different titles)
and compare average view duration and "viewed vs swiped away" in YouTube Studio.

## Adding your own graphics

1. Put the file in `assets/` (images, or video clips).
2. Describe it in `assets/assets.json` so the planner knows when to use it. Name the parts worth pointing at as `regions`
   (boxes as 0–1 fractions of the picture: `[left, top, right, bottom]`):

```json
"grade-screen.png": {
  "description": "A graded attempt: 92% ring, '6 of 7 checks passed', the missed check with its reason.",
  "regions": { "score": [0.74, 0.3, 0.8, 0.41], "missed": [0.74, 0.55, 0.98, 0.85] }
}
```

The storyboard can then spotlight and mark them:
`"focus": [{ "region": "score", "at": 1.0 }], "marks": [{ "type": "circle", "region": "score" }]`.
The camera takes keys `[[seconds, centreX, centreY, zoom], …]`, where zoom 1 shows the whole picture.

To use app footage instead, record a scene with `../v2/record.mjs` (it writes `frames/<scene>/` with `meta.json`).
Then use `{ "type": "footage", "dir": "<that folder>", … }`.

## Brand and voice

`brand.json` holds the name, logo, URL, accent colour, audience, voice and the **product facts**. The closing scene
may only claim what's listed there, so keep the facts true and current.
To use the harness for another brand, change this file and `assets/logo.svg`.

## What we learned making the intro (and built in here)

**Story**
- Show, don't tell. Explain with one picture of the mechanism that changes step by step: packets that miss and pile
  onto the database, keys that walk to a new server. A caption names what just changed; it never explains what the
  picture already shows. Most of a short is visual scenes; at most two are mostly words.
- Start from the need: the tension or failure, then why it happens, then the idea that fixes it, then the ask.
  This follows the product's first-principles rule: say why before what.
- One idea per scene, about 10 large words on a phone screen. Every claim must be true; numbers are well known or
  clearly examples.
- The red pen marks what breaks and the violet marks the fix. That colour code carries the story without a voiceover.
  Packets use it too: white is an ordinary request, violet a good outcome, coral a miss or an error.
- Let the engine compute anything that can be computed (keys moved, owners, load). Numbers on screen are then right
  by construction.
- Then check the words against those numbers. A planner that can't see the picture will write "one server owns most
  of the ring" over a 43/17/40 split, or "every user" when 9 of 12 keys moved. The brief explains how to read
  ownership from the angles, but feeding the computed counts back and asking for corrections is what catches it.

**Narration and teaching**
- A voice explains far more than captions can: the picture moves while the narrator says why, so the eye never has to
  choose between reading and watching. On-screen text shrinks to labels and a headline.
- Ask before you show. A question, a visible "?" and a beat of silence make the viewer predict; the answer then lands
  as a confirmation or a surprise, and either is remembered.
- Follow one example (one key, one user, one client) through every scene, and tag it on screen.
- Time to the voice. A short that runs long is cut in words. The first Shorts felt slow for the format, so the
  whole film now plays 1.375× faster with the pitch kept (`pace`), on top of the voice's own 1.2 speed: about 3.5
  words a second, 140 words in 40 seconds.
- Word-level timings from the speech engine drive the captions, so the lit word is the spoken word. Keep URLs
  captioned as written ("whiteboard.venv.in") while the voice says "dot", but only real host names: "the dot
  product" stays as said.
- Sounds mark actions, quietly: they sit 45% lower while the voice speaks, and the mix is normalized to -14 LUFS,
  what YouTube plays everything at.
- Look at it as a first-time viewer before rendering: stills of each question and step, with what's said over them,
  catch a term used before it's explained or words that describe something the picture doesn't show.

**Type and design**
- A display face (Bricolage Grotesque) for headlines, Inter for the rest, a mono face for labels and chips, and a hand
  (Caveat) only for pen notes.
- One accent colour, with the drawn underline used once.
- Words rise in one after another with a little blur. Each scene leaves quickly (0.34 s) and the next comes straight in.
- Keep everything in the Shorts safe area (x 80–960, y 250–1420): the player draws its title and buttons outside it.
- Never crop the focus text. Show a wider shot and dim the rest with a spotlight instead of zooming until words fall
  off the edge.

- Owners (servers, shards) get six colours chosen to stay distinct from the violet accent and the coral pen.
- A picture should fill the space it's given: small flows are drawn bigger, and the ring takes all the height left
  after its load bars. Keys sit on an inner orbit so server chips never cover them.

**Engineering**
- Every frame is a function of time: render at any fps or resolution, with no dropped frames. CSS transitions and
  real-time animation are banned from the engine.
- Exit times use `1e9`, not `Infinity`: `Infinity − Infinity` is NaN, and a NaN style is silently ignored.
- Hide finished scenes with `display: none`. With `visibility: hidden`, a child that sets `visibility: visible` still
  shows through.
- Between video shots, dip through dark. A dissolve between two crops reads as a double exposure.
- Cut past page scrolls in footage: screen recordings at 30–45 fps judder when scrolled at 60.
- Recording real UI (in `../v2/record.mjs`):
  - CDP screencast is CSS resolution only (720p looks soft).
  - Grab Playwright screenshots in a loop with the page slowed 5× (`Animation.setPlaybackRate`) for sharp 4K frames
    at about 40 fps.
  - Don't use a CDP `clip.scale` or a second metrics override: both change the device pixel ratio for a moment, which
    breaks canvases and swallows clicks.
- Time everything in one place. `timeVisual()` gives every step and action its start and length; the engine only
  reads them, so captions, `.srt` cues and stills always line up with the motion.
- Anything drawn by a step (a note, a pen mark) must be told about times before its step too, or it shows from the
  first frame.
- Check before trusting: a still per step, the contact sheet, and the jump detector. They caught every problem
  that made it into a draft.

## Tests

`npm test` runs the regression tests in `tests/` with Node's own test runner: free and offline (a fake planner
stands in for Claude or Codex, nothing is narrated), about 10 s. They cover:

- the jump check finding a known hard cut (and saying so when it couldn't run);
- an invalid imported storyboard leaving the saved one untouched;
- the final words being fact-checked after a review rewords them or a trim cuts them;
- scene durations that aren't finite, positive numbers being refused;
- the bundled examples passing validation.

## Needs

- An ElevenLabs API key for the narration (above). Each short's script is roughly 650–1,000 characters (half that is billed on turbo), plus
  about a minute of transcription for the listening check. Without a key: macOS, with the Xcode command line
  tools for `swiftc` (`xcode-select --install`).
- Node 18+, ffmpeg, the planner's CLI (Codex, or Claude Code's `claude`, already signed in), and Playwright's
  Chromium.
  - Playwright is found in a local `node_modules`, `PLAYWRIGHT_PATH`, or the npx cache. `npm install` here installs it.
- An internet connection for the fonts (Google Fonts) and for Edge's voices.
- For the fallbacks and the HyperFrames engine: `npm install` (hyperframes, gsap), and `edge-tts` in `tools/.venv`
  (`uv venv tools/.venv && uv pip install --python tools/.venv edge-tts`). Whisper downloads its model (about
  500 MB) on first use.
- Each `make-short "<topic>"` makes about four to eight planner requests (storyboard, fact check, first-viewer
  review with its stills, a re-check, and a trim if it runs long; more if one needs fixes), billed like any other
  Codex or Claude Code use. Rendering a `--storyboard` makes none (`--check` and `--review` do).
