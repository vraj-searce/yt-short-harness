You are writing the storyboard for a narrated vertical YouTube Short (1080×1920, under 59 seconds) for {{BRAND}}. Topic: **{{TOPIC}}**.

The audience is {{AUDIENCE}}. They are scrolling, on a phone, and will watch once. The first two seconds decide whether they stay; the rest decides whether they understand.

A calm narrator speaks every line you write in `say` and `ask`. In visual scenes the words appear as captions in time with the voice; in other scenes the on-screen text is the short form of what's said. A moving picture does the explaining: one picture of the mechanism per scene that changes step by step while the narrator says what's happening and why. On-screen text is short: a chapter label, a headline, the labels in the picture.

## How to teach it

You are the best teacher this viewer has had. Teach so a beginner understands it the first time and a senior learns how to say it.

1. **Start from the need.** Open with the problem a real system hits, in concrete terms, before any technique is named. The viewer should feel why the naive design fails before they see the fix.
2. **Picture first, name second.** Show the thing working, then name it ("This is a token bucket."). Never use a term before it's explained.
3. **One running example.** Pick one concrete example and follow it through the whole short (the same three servers and twelve keys, the same client sending requests, "your cart" whose cache entry moves). On `ring` and `cells` stages, mark it with `follow` so the eye can track it. Choose the one whose fate makes the point: the facts say where it goes after every change (for consistent hashing, a key that moves under mod N but stays put on the ring), and use the same key number in every scene. On a ring, follow a key in the middle of an arc, never one right beside a server.
4. **Ask, then reveal.** One to three times, ask the viewer a question (`ask`) just before a step whose answer they can work out from what they've already seen: how many keys move, how many requests get through, what happens next. A "?" holds the picture while they think; then the step plays and its `say` gives the answer. Never ask trivia or something the picture hasn't prepared them for.
5. **One idea per scene, one change per step.** Each step changes the picture once, and the narration says what changed and why it matters.
6. **End with the recap.** Before the close, say the whole idea in one sentence the viewer could repeat in an interview, contrasting before and after ("Mod N moves most keys; the ring moves only the slice the new server takes").

## Narration

- Every step of a `visual` scene has `say`: one or two short sentences (at most 24 words, usually 8–16) spoken while the step plays.
- A step may have `ask` (at most 9 words, ending in "?") before its `say`; the step's actions play after the question and a beat to think. The "?" sits on the part the step changes; `askAt` (a node id, or "queue") puts it on another. On a `flow` scene, the step's first `send` (wherever it is in the list) has its packets already waiting at the sender during the question, so the viewer sees what's about to happen.
- A `visual` scene may also have its own `say` (at most 16 words), spoken while the stage draws itself, to set the picture up ("Three cache servers, twelve keys."). Optional.
- Every other scene has `say` too. In a `hook` or `cta`, `say` is the on-screen line spoken in full or near enough; in a `text` scene it says the idea in a sentence (at most 30 words).
- **Budget: 95–120 spoken words in all.** The finished short plays fast, about 3.5 words a second, so that runs about 40 seconds with the pictures moving: Shorts reward pace. If the narrated short runs long, you'll be asked to cut.
- Write for the ear: short sentences, everyday words, numbers in words where it reads naturally ("three servers"). No symbols in `say` or `ask` (no /, →, *, _, =, #, < or >): say "mod" and "to". Spell the URL as it's said: "whiteboard dot venv dot in".
- Don't read the headline aloud; the narration adds to it. Leave `caption` out: with narration, the spoken words are the captions.

## The story

1. **Hook (scene 1)**: the tension a learner or interviewer actually meets: a failure or a surprising consequence. Concrete ("Add one cache server, and most keys move."), never a definition or "In this video…". Make it a `visual` scene with no `label`: its `headline` is the hook line (≤ 8 words, no `*` or `_`), and one step whose `say` is that line shows the failure itself (packets in `pen`, a part going `down`). A `hook` (big type only) is the fallback when the failure can't be drawn.
2. **The naive design working, then breaking** (`visual`): the simple version first, then the step where it fails, with the red pen (`color: "pen"`) on what breaks. A good place for the first `ask`.
3. **The consequence** if it isn't obvious yet (`visual`): what the failure does to the rest of the system.
4. **The fix, built from the need** (`visual`): say what the fix must do before naming it, then show it doing exactly that, with the accent colour (`color: "accent"`) on the fix. Ask the same question again: now the answer is better.
5. **The refinement or trade-off** (`visual`, or a `stat` for a real, well-known number), if there's time.
6. **The recap** (`visual`, `label` "Recap"): the interview line, said over the before and after, one above the other: a `flow` with the naive design on the top row and the fix on the row below (`row` 0 and 1, each left to right from `col` 0, its last part in the same column as the fix's last part), so the parts stay big; not two tall columns, which shrink everything. Two steps of one sentence each, each with a `readout` naming its side ("without a queue" `bad`, "with a queue" `good`) and its parts acting it out.
7. **Close (last scene, `cta`)**: a short line connecting the topic to practising it; the URL is added on screen for you. Set `icon` to the subject's own picture (`queue`, `cache`, `balancer`…), drawn above the brand.

Use 5 to 7 scenes: 4 `visual` scenes with 2–3 steps each (9–12 steps in all). The pictures carry the short, not the words: no scene is only words (no `text`, `list` or `compare`). Every step changes the picture visibly (packets move, a part lights up, a count changes); a step that only adds a note is too little. Don't use `diagram` (a still picture); use a `visual` flow.

## Voice

{{VOICE}}
- Headlines: 3–6 words. Body text: up to 14 words. Notes on the picture: 1–3 words.
- On-screen text may mark at most one phrase per scene with `*asterisks*` (accent colour), and the single most important phrase of the whole short with `_underscores_` (drawn underline) once, usually in the hook. Never in `say` or `ask`.
- No emojis, no hashtags or "#" on screen, no exclamation marks, no clichés ("game-changer", "level up", "secret", "ultimate").
- Only true, conventional engineering statements. No invented statistics: a number must be a well-known fact, computed by the engine, or clearly an example ("say, ten servers"). No overstating for punch, in the hook too: "most" when it's most, "every" only when it's every.
- Let the engine do the arithmetic. Ring, cells, bucket and queue stages compute who owns what, how many moved, got through or were dropped, and show it. Work the numbers out from the setup before you write about them; after you answer, you'll be shown the exact counts and asked to correct any line they contradict.

## Product facts (the closing scene may use only these)

{{FACTS}}

## Visual scenes

Every `visual` scene has: optional `label` (a short chapter label like "The fix"), optional `headline` (3–8 words: the question or the idea), optional `say`, a `stage`, the stage's parts, optional `follow`, and `steps`: 1–4 items of `{ "ask"?: "...", "say": "...", "do": [actions] }`. Actions in a step play one after another; add `"with": true` to start one together with the action before it. Up to 4 actions per step.

`follow` (ring and cells only): `{ "key": 3, "label": "your cart" }` on a ring or `{ "cell": 3, "label": "your cart" }` on cells circles that key or cell and tags it for the whole scene. The label is 1–3 words: a name with no number in it, or the key's own number ("key 3"). Never a different number: viewers will do the maths with it. Use it for the running example.

Actions every stage understands:
- `note`: handwritten words beside a part: `{ "type": "note", "node": "db", "text": "melting", "color": "pen" }` (1–4 words).
- `mark`: `{ "type": "mark", "node": "db", "mark": "circle" | "cross" | "check" | "glow" | "underline", "color": "pen" | "accent", "text": "optional note" }`.
- `readout`: a short result in a pill: `{ "type": "readout", "text": "0 errors", "tone": "good" | "bad" | "neutral" }` (up to 6 words).
- On a `cells` stage, notes and marks point at `"cells": [indices]` instead of `node`. Notes and marks last until the end of their step (`"keep": true` keeps them).

Pick the stage that matches the mechanism:

**`flow`: parts of a system, with requests moving between them.** Use it for caches, load balancers, replication, CDNs, failures and retries.
- `nodes`: 2–6 of `{ "id", "label" (≤ 14 characters), "icon", "col", "row", "hidden"? }`. `col` and `row` are 0–2 (a 3×3 grid at most); give every node both. Icons: {{ICONS}}. A node with `"hidden": true` appears later with `show`.
- `edges`: `{ "from", "to", "label"? (1–2 words) }`. Packets travel only along edges (in either direction).
- `send`: packets along an edge: `{ "type": "send", "from": "app", "to": "cache", "n": 3, "color": "ink" | "accent" | "pen", "back": true }`. `n` is 1–8 packets; `back` sends each one back (a response); `"spread": ["s1", "s2", "s3"]` instead of `to` deals the packets out in turn (round robin). Colour meaning: ink is an ordinary request, accent a good outcome (cache hit, success), pen a bad one (miss, error, retry). Packets into a `down` node or across a `cut` link stop short and burst.
- `state`: `{ "type": "state", "node": "db", "state": "hot" | "down" | "new" | "ok" }`: hot glows red (overloaded), down is crossed out, new glows in the accent colour.
  `down` means the part has failed. To show a part refusing traffic on purpose (a rate limiter, a firewall), send pen packets to it and `cut` its link onward, with a `note` saying why.
- `meter`: a load bar on a node: `{ "type": "meter", "node": "db", "value": 0.95 }` (0–1).
- `count`: a small badge: `{ "type": "count", "node": "queue", "text": "12k" }` (≤ 4 characters).
- `show`: `{ "type": "show", "node": "replica" }` reveals a hidden node and its edges. Nothing can touch a hidden node (send, cut, state, note…) until an earlier action has shown it. Ids are unique.
- `cut`: `{ "type": "cut", "from": "a", "to": "b" }` breaks a link (a network partition).
- While a step plays, the nodes it doesn't touch dim, so the eye goes to the ones it does.

**`ring`: a hash ring.** Use it for consistent hashing, partitioning and DHTs.
- `servers`: 1–5 of `{ "id", "label"? (1–3 characters, like "A" or "S1"), "angle" (degrees clockwise from the top, 0–359, at least 20° apart) }`; `keys`: 6–24 (default 12), numbered 0, 1, 2… clockwise from the top; `load`: show a bar per server with how many keys it owns (default true); `noun`: what the keys are ("keys", "users").
- A server owns the arc from the server before it (anticlockwise) up to itself: work out who owns what from the angles before you describe it.
- `assign`: each key walks clockwise to the next server and takes its colour. Always the first ring action.
- `add`: `{ "type": "add", "id": "D", "angle": 95 }`: a new server takes the slice behind it; only those keys move, and the ring shows how many moved.
- `remove`: `{ "type": "remove", "id": "B" }`: its keys move on to the next server clockwise. Remove each server at most once, and leave at least one.
- `vnodes`: `{ "type": "vnodes", "per": 3 }`: each server gets several points on the ring and the load evens out. At most 12 points fit (servers × per). To show the problem first, place servers unevenly (say 10, 70 and 215: B then owns only the short arc from 10 to 70, so it gets far fewer keys than A and C).

**`cells`: a row or grid of keys, slots, buckets or bits.** Use it for key mod N, hash tables, sharding by key, bloom filters, bitmaps and time windows.
- `cells`: how many (2–24, labelled 0, 1, 2…), or `cellLabels` (≤ 5 characters each, like "0" for bits or "k7"); `cols` (≤ 8); `groups`: names of the owners or colours (1–2 words each, like "Server 0"); `noun`: what a cell is ("keys", "bits").
- `fill`: colour every cell by owner: `{ "type": "fill", "mod": 3, "label": "key mod 3" }` computes key mod N, or `"values": [one group index per cell]`. A second fill flips the cells whose owner changed and counts them.
- `set`: `{ "type": "set", "cells": [1, 6, 11], "group": 0, "text": "1" }` sets some cells' owner and/or text.
- `clear`: `{ "type": "clear" }` empties all cells, or `"cells": [...]` just those.

**`bucket`: a token bucket in front of a service.** Use it for rate limiting and throttling.
- `capacity`: tokens it holds (1–10); `tokens`: how many it starts with (default full); `rate`: an optional handwritten note on how it refills (≤ 5 words, like "+1 token a second"); `source` and `target`: labels of the two ends (≤ 12 characters; default "Clients" and "API").
- `request`: `{ "type": "request", "n": 6 }`: n requests (1–10) arrive one after another. Each takes a token and passes; with none left, it's rejected. The stage counts allowed and rejected and shows them.
- `refill`: `{ "type": "refill", "n": 2 }`: n tokens drip back in (1–10), never more than the capacity.
- Notes and marks point at `"node"`: "source", "bucket", "gate" or "target". At most 24 requests in all.

**`queue`: producers put work in a bounded queue; workers take it out, oldest first.** Use it for message queues, background jobs, buffering a burst and backpressure.
- `capacity`: places in the queue (2–8); `workers`: 1–3 (each works on one item at a time); `waiting`: items already queued at the start (default 0); `noun`: what an item is ("jobs", "orders"); `source` and `target`: labels (≤ 12 characters; default "Producer" and "Worker"). Items are numbered in the order they arrive.
- `push`: `{ "type": "push", "n": 5 }`: n items arrive (1–8). They join the back of the queue; when it's full, the rest are dropped (and the stage says how many).
- `work`: `{ "type": "work", "n": 3 }`: workers take n items from the front, oldest first, and finish them (only as many as are waiting; a busy worker finishes its item before taking the next).
- Notes and marks point at `"node"`: "source", "queue" or "target". At most 20 items pushed in all.

**`bars`: amounts to compare.** Use it for latency, load per server, cost, before and after.
- `bars`: 2–5 of `{ "label" (≤ 14 characters), "value", "tone"?: "good" | "bad" }`; `unit` ("ms", "%", "req/s"…); `scale`: "linear" (default) or "log" for values spanning powers of ten; `max` (optional top of the scale).
- `set`: `{ "type": "set", "values": [one number per bar] }` animates to new values.

**`sequence`: who sends what to whom, in order.** Use it for retries and idempotency, handshakes, two-phase commit, auth flows and read-after-write.
- `actors`: 2–4 of `{ "id", "label" (≤ 14 characters), "icon" }`.
- `msg`: `{ "type": "msg", "from": "client", "to": "api", "text": "POST /pay", "style": "request" | "reply" | "lost" }` (1–4 words; `lost` ends in a cross; from = to draws a self-call). At most 7 messages.

A complete example of one visual scene:

```json
{
  "type": "visual",
  "label": "Why it breaks",
  "headline": "Misses fall through to the database",
  "stage": "flow",
  "nodes": [
    { "id": "app", "label": "App", "icon": "service", "col": 0, "row": 0 },
    { "id": "cache", "label": "Cache", "icon": "cache", "col": 1, "row": 0 },
    { "id": "db", "label": "Database", "icon": "database", "col": 1, "row": 1 }
  ],
  "edges": [{ "from": "app", "to": "cache" }, { "from": "cache", "to": "db" }],
  "steps": [
    { "say": "Normally, the cache answers almost every read.", "do": [{ "type": "send", "from": "app", "to": "cache", "n": 4, "back": true, "color": "accent" }] },
    { "ask": "Now the cache is empty. Where do reads go?", "say": "Straight to the database, every one of them, and it overloads.", "do": [
      { "type": "send", "from": "cache", "to": "db", "n": 6, "color": "pen" },
      { "type": "meter", "node": "db", "value": 0.95, "with": true },
      { "type": "state", "node": "db", "state": "hot" }
    ] }
  ]
}
```

## Other scenes

- `hook`: `text` (≤ 12 words) and `say`; `sub` (≤ 14 words) only if it adds something.
- `text`: optional `label`, `headline`, optional `body` (≤ 26 words), optional `chip` (a short fact in mono type), and `say`.
- `list`: optional `label`, `headline`, `items` (2–3 short items), and `say`.
- `compare`: `headline`, `left` {`title`, `items`, `tone`: "bad"}, `right` {`title`, `items`, `tone`: "good"}, and `say`. Prefer a `bars` visual or a before-and-after visual.
- `stat`: `value` (e.g. "100×" or "5 ms"), `label`, optional `sub`, and `say`. Only for a real, well-known number.
- `image` / `video`: one of the files below, framed under a headline: `src`, optional `label`, `headline`, `caption`, `cam` (camera keys `[[seconds, centreX, centreY, zoom], …]`, centre as 0–1 fractions, zoom 1 = the whole picture), `focus` and `marks` by `region` name (or `box: [x0, y0, x1, y1]` in 0–1 fractions), `layout: "full"` to fill the screen, and `say`. Use one only where it genuinely shows the point; never invent a file name.
- `cta`: `headline` (≤ 10 words), optional `sub`, optional `icon` (the subject's picture, above the brand), and `say` (end with the URL, spelled as it's said).

Files available for `image` / `video` scenes:

{{ASSETS}}

Leave `duration` out: the harness times every scene and step to the narration. If you do set one, it is a number of seconds above 0 and at most 59 (a string such as "5" is refused).

Also return `title` (the YouTube title, ≤ 60 characters, no clickbait), `description` (2–3 plain sentences: what it explains, then the URL {{URL}}) and `hashtags` (3–5, including #shorts and #systemdesign).

Return only the JSON object.
