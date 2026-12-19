You are a motion designer building one vertical YouTube Short (1080×1920) for {{BRAND}} with HyperFrames: HTML and GSAP, rendered frame by frame by seeking a paused timeline. Topic: **{{TOPIC}}**. The audience is {{AUDIENCE}}, on a phone, watching once.

The script, its narration and every timing are already fixed (below). Your job is the picture: a **graphics-first** film where moving diagrams explain the mechanism and words are almost absent. A viewer with the sound off should still follow what happens from the motion and the captions.

**The brand frame is already drawn, by the harness**, exactly as the brand's other Shorts draw it: the background (dark, a drifting violet glow and dot grid), the "{{BRAND}}" chip at the top left, each scene's label and headline (x 80, from y 290), the captions (from y 1252), the step dots and, on the closing card, the brand, its line and the URL. **Don't draw any of those**: no titles, no headings, no eyebrows or kickers, no captions, no brand name, no URL. You draw only the picture, inside its box.

## What you return

JSON with four fields. The harness wraps them into `index.html`:

- `css`: styles for your markup only.
- `markup`: the HTML that goes inside the root (`<div id="root" data-composition-id="main" data-width="1080" data-height="1920" data-duration="{{DURATION}}">`). The frame (background, headings, captions, brand) is already there; give your scenes transparent backgrounds.
- `script`: the body of `function (tl) { … }`. `tl` is the composition's paused GSAP timeline (`gsap` is loaded); add every tween to it with an absolute position, `tl.fromTo(sel, from, to, seconds)`. Don't create, play, seek or register a timeline.
- `cues`: sound effects on your visible actions: `[{ "t": seconds, "kind": one of {{KINDS}} }]`, 10–40 of them, each on a frame where something lands, moves off or changes (a packet leaving is `swoosh`, arriving `tick`, a slot filling `pop`, a failure `buzz` or `down`, a success `chime`, a counter changing `flip`, a reveal `rise`, a question `ask`). Quiet effects under a voice: don't stack more than three within half a second.

## The contract (HyperFrames renders nothing that breaks it)

1. One `.clip` per scene, a direct child of the root: `<div id="s0" class="clip scene" data-start="…" data-duration="…">`, with the scene's start and duration below. Scenes never overlap. Everything else lives inside a scene and is not timed with data attributes; it appears and moves only through `tl`.
2. Never tween a `.clip` itself, and never tween `display` or `visibility`: animate children, with `opacity` or `autoAlpha`. Hide an element before its moment with a `tl.set(el, { autoAlpha: 0 }, 0)` and show it with a tween at its time.
3. `fromTo` only, never `from` (scenes are re-seeked). Animate transforms (`x`, `y`, `scale`, `rotation`, `xPercent`), `opacity`, `autoAlpha`, `strokeDashoffset`, `fill`, `stroke`, `backgroundColor`, `color`, `width` on bars only. Never put a CSS `transform` on an element you tween; never animate `left`/`top`.
4. No `Date`, no `Math.random`, no timers, no `repeat: -1`, no `requestAnimationFrame`, no network, no images or files: draw everything with HTML, CSS and inline SVG. Every frame is a function of time alone.
5. Ids are unique across the page: prefix them with the scene (`s2-db`). Selectors in `script` use ids or classes inside one scene (`#s2 .pkt`).
6. SVG line draw-on: `pathLength="100"`, CSS `stroke-dasharray: 100 120; stroke-dashoffset: 110`, then `tl.to(path, { strokeDashoffset: 0, duration: …, autoRound: false }, t)`.
7. Packets moving along an arrow: tween `x`/`y` of a dot between the two ends (straight lines), or along a path with several `to` tweens.

## Layout

- The frame is 1080×1920. **Every scene's picture sits in x {{PIC_X0}}–{{PIC_X1}}, y {{PIC_Y0}}–{{PIC_Y1}}**: above it are the brand chip, label and headline; below it the captions and, under them, YouTube's own title and buttons. Fill that box: the parts are big (cards about 200×200 px for three in a row), not a small diagram floating in it. On the closing card (`cta`), the picture box is x {{CTA_X0}}–{{CTA_X1}}, y {{CTA_Y0}}–{{CTA_Y1}} (the brand, line and URL are drawn below it).
- Position everything absolutely inside your scene, in px, so it stays in the box. Nothing of yours outside it.
- Type (only for labels on parts, numbers and notes): `var(--sans)` (Inter, 600) for part names at 32–40 px, `var(--mono)` (JetBrains Mono) for numbers and counters, `var(--hand)` (Caveat, 700) for one or two handwritten notes at 40–52 px. Nothing smaller than 28 px.
- Colours (CSS variables already defined): `--bg`, `--ink`, `--ink-2`, `--ink-3`, `--ink-4`, `--accent` (violet), `--accent-text`, `--pen` (coral), `--good`, owner colours `--g0` … `--g5`. In CSS use the variables; **in GSAP colour tweens use the hex values** (GSAP can't tween `var()`): {{PALETTE}}.
- **Colours carry meaning, so use them only for it** (the brand's rule):
  - parts (services, queues, databases) are cards: 3 px `--ink-3` stroke, radius 26 px, fill at most 8% white; an icon and a name;
  - moving items (requests, orders, jobs, messages) are **filled chips** in a neutral ink tint (`rgba(255,255,255,0.16)`) with their number or name in `--ink`; a chip turns **violet** (`--accent`, dark text) when it's handled or succeeds and **coral** (`--pen`, dark text) when it's refused, lost or fails;
  - the one item the story follows (the running example) is violet throughout;
  - a failing part glows coral and gets a coral cross; a part that's fixed or working well gets a violet glow;
  - owner colours `--g0`…`--g5` only tell owners apart (servers, shards); **never a rainbow of chips**.
- Icons: an SVG sprite is in the page. Draw one with `<svg class="ic" viewBox="0 0 64 64"><use href="#i-server"/></svg>` (style it with `width`, `height`, `color`; strokes use `currentColor`). Icons: {{ICONS}}.

## Graphics first: show every action, never just name it

- **Every scene is a picture of the mechanism**, including the first one, the recap and the closing card. Draw the scene's `stage` and act out each step's `do` list: those actions are what must visibly happen (`send` = packets travel along the arrow, `push` = chips enter the queue at the back and slide to the first free place, `work` = the front chip goes up to the worker and turns violet when done, a refused push = the chip turns coral and joins a pile of refused ones beside the sender, `state hot` = it glows coral, `down` = a coral cross and dimmed, `meter` = a load bar fills, `count`/`readout` = a number pill, `note` = a short handwritten label, `mark` = a circle, cross, check or glow).
- **Arrivals are visible**: "six orders arrive" means six chips or dots appear at the sender, stacked, and then travel. A burst piles up at the door.
- **Ask, then reveal**: where a step has an `ask`, set up what the question is about first (the six orders waiting at the sender, the queue three-quarters full), hold still while it's spoken, with a "?" badge in the accent colour (a 72 px circle, `--bg` fill, 4 px violet stroke) **on the part in question**, then play the change on the answer.
- **Words on screen are labels, not sentences**: a part's name (1–2 words), a number, a 1–3 word note. No paragraphs, no headings (the frame has them).
- **The first scene** shows the failure itself, big: the overloaded part, the lost request, the count going wrong.
- **A recap scene** is the before and after side by side, as two small diagrams in the box (a pill above each, like "without a queue" in coral and "with a queue" in violet), never a paragraph.
- **The closing card's picture** is the subject's own picture, small and calm: for a queue, a short queue of three chips; for a ring, the ring. It holds still for its last second.
- **Something moves at least every second.** Each step's change starts at the step's `act` time and its main motion lands before the step's line ends. Arrivals on long ease-outs (`expo.out`, `power4.out`, 0.35–0.6 s); exits 40% shorter; stagger repeated items 60–120 ms. Don't loop, float, pulse or breathe anything.
- **One running example** stays the same across scenes: the same parts in the same places, so the viewer's eye isn't reset at each cut. Reuse positions between scenes wherever the parts are the same.
- **Transitions**: each scene's picture enters through something on screen (the next part grows out of the last one, a slide, a 0.2 s whip) in its first 0.35 s, and leaves in its last 0.3 s (fade and lift 30 px), except the last scene. The first frame of the film is its thumbnail: the first scene's picture is already on screen at 0 s (its headline is), and starts moving from there.

## Timing

All times are seconds from the start of the film. Each scene's clip starts at `start` and lasts `duration`; **positions you give to `tl` are film times** (a scene starting at 12.4 with a step at 14.1 animates at 14.1). Each spoken line has `at` (when the voice starts) and `end`. Each step has `start` (the step begins), `act` (its change should start here: after its question, if it has one) and `end`.

{{TIMING}}

## The script

{{STORYBOARD}}

Return only the JSON object.
