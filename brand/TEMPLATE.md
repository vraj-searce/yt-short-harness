# Whiteboard Studio Shorts template

This is the frame every Short uses, whichever engine draws the picture.
- `frame.css` holds the CSS.
- `reference.png` is one frame of it.
- `reference-sheet.jpg` is a full short.

The A/B test on "Message queues" (2026-12-19) picked this frame over HyperFrames' own; see "What the A/B taught us".

## The frame (1080×1920)

| Part | Where | Style |
|---|---|---|
| Background | full frame | `--bg` near-black violet. A violet glow 1500 px wide drifts slowly. A dot grid (34 px, 8% white) drifts slowly and fades toward the edges. A vignette darkens the corners. |
| Brand chip | x 80, y 158 | logo 44 px + "Whiteboard Studio", Bricolage Grotesque 700 30 px, `--ink-2`; on every scene except the opening one and the closing card |
| Scene label | x 80, y 290 | a 48 px violet rule, then the label in Inter 600 30 px, `--ink-2`, sentence case ("The fix"), never all caps |
| Headline | x 80, 28 px under the label, 880 px wide | Bricolage Grotesque 700 72 px, tracking -0.038em; at most 2 lines; `*words*` in `--accent-text` |
| Picture | 38 px under the headline, to about y 1228 in the html engine (HyperFrames picture box: y 540–1220), x 60–1020 | the diagram; it fills this box |
| Caption | centred, y 1252–1256 | Inter 700 52 px (`.subs`), `--ink`, the phrase being said; the word being spoken lights in `--accent` |
| Step dots | centred under the caption | 10 px dots; the current step in violet |
| Below y 1420 | — | background only: the Shorts player draws its title and buttons there |

**Colours.**
- **Violet (`--accent`)** marks the fix, or something good.
- **Coral (`--pen`)** marks what breaks.
- **Ink** is ordinary: requests, parts and labels.
- **Owner colours (`--g0`–`--g5`)** are only for telling owners apart (servers, shards). Never use them for decoration.

**Type.**
- Bricolage Grotesque is for the brand chip and headlines.
- Inter is for labels and captions.
- JetBrains Mono is for counts and readouts ("6 of 8 waiting").
- Caveat is only for pen notes ("next out", "timed out").

## How each engine uses it

- **html engine** (`engine/`): `engine.css` imports `frame.css`; `engine.js` and `visual.js` lay out the chip,
  label, headline, picture, caption and dots as in the table.
- **HyperFrames** (`src/hyperframes.mjs`): the harness draws the same frame itself, from `frame.css`, with the same
  motion (the drifting glow and grid, headline words rising, captions lighting word by word, step dots). The
  planner draws only the picture, in x 60–1020, y 540–1220 (on the closing card, y 280–640, above the brand,
  line and URL), and is told the colour rules below.

## What the A/B taught us

**Keep from the html engine (A):**
- The frame above: background, brand chip, label, headline, type and placement.
- The restrained colours.

**Take from HyperFrames (B): show every action, don't just name it.** (What we asked for; see "Built in since" below for what the html engine does today.)
1. **Arrivals are visible.** "Six orders arrive" means six things fly in and pile up at the door. It doesn't mean a caption over a still diagram.
2. **The objects being taught are drawn, and they move.** The orders are drawn as chips that travel along the arrows into the queue and out to the worker. A failing service gets a crossed box and its caller lights up in coral.
3. **Questions point at the thing.** The "?" sits on the part the question is about, such as the empty slot or the service that may fail. It doesn't float on its own.
4. **No scene is only words.**
   - The hook shows the failure, with a crossed box and a failure count.
   - The recap shows a side-by-side "without / with queue" diagram, not a paragraph.
   - The closing card shows the subject's own picture (a small queue with 3·2·1) above the brand and URL.
5. **Bigger.**
   - The parts are about 200 px wide, not about 180.
   - Moving objects are filled, not outlined.
   - The picture uses its whole box.
6. **Rejections are shown.**
   - Refused orders appear as coral crossed chips beside the full queue.
   - The capacity is a pill ("3/4").
   - An arrow back to the sender shows backpressure.

**Colour on the moving objects: brand-coded, not a rainbow.**
- HyperFrames gave each order its own colour (cyan, yellow, pink…).
- That reads well, but it spends the colours that carry meaning here: violet = fixed and coral = broken stop standing out.
- The numbers on the chips already say which order is which.
- So, from now on:
  - order chips are filled in a neutral (html engine: solid `oklch(0.36 0.012 278)`; HyperFrames brief: `rgba(255,255,255,0.16)`), with the number in `--ink`;
  - a chip turns violet when it's handled and coral when it's refused or lost;
  - the one chip the story follows (the running example) is violet throughout (asked of the HyperFrames planner; not yet built in the html engine);
  - owner colours stay for owners.

**Reference short:** `examples/message-queues.storyboard.json` (rendered as `shorts/message-queues-v2/`), the version picked after the second A/B.

**Built in since (2026-12-19).** In the html engine:
- the queue stage is drawn as a row of cards (sender, worker) over a full-width queue; refused items pile up in coral beside the sender;
- flow cards are bigger;
- during a question, the step's first `send` waits at the sender as a stack of packets;
- the "?" is a badge on the part the step changes (or the node named by the step's `askAt`);
- the closing card takes an `icon`.

Not built in the html engine yet: crossed refused chips (they're plain coral), a capacity pill (it's the text "n of cap waiting"), a backpressure arrow back to the sender, and a violet followed chip.

The planner brief (`src/prompt.md`) now asks for:
- a drawn hook (a `visual` with the hook line as its headline);
- a drawn recap (before on the top row, after on the row below, so the parts stay big);
- no scene that is only words.
