#!/usr/bin/env python3
"""Microsoft Edge's online voices (edge-tts) for the harness's fallback narrator.

stdin: JSON [{"id": "...", "text": "..."}]; args: voice rate outdir. Writes <outdir>/<id>.mp3 per line and prints
JSON [{"id", "file", "words": [{"text", "start", "end"}]}] (seconds). Word times come from Edge's WordBoundary events.
"""
import asyncio, json, os, sys
import edge_tts

async def one(item, voice, rate, outdir):
    path = os.path.join(outdir, f"{item['id']}.mp3")
    words = []
    com = edge_tts.Communicate(item["text"], voice, rate=rate, boundary="WordBoundary")
    with open(path + ".tmp", "wb") as f:
        async for chunk in com.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start = chunk["offset"] / 1e7
                words.append({"text": chunk["text"], "start": round(start, 3), "end": round(start + chunk["duration"] / 1e7, 3)})
    os.replace(path + ".tmp", path)
    return {"id": item["id"], "file": path, "words": words}

async def tried(item, voice, rate, outdir, tries=5):
    # the free service sometimes closes the connection before any audio (close code 1006): wait and ask again
    for attempt in range(tries):
        try:
            return await one(item, voice, rate, outdir)
        except Exception as e:
            if attempt == tries - 1:
                raise
            print(f"edge: line {item['id']} failed ({type(e).__name__}), trying again", file=sys.stderr)
            await asyncio.sleep(1.5 * 2 ** attempt)

async def main():
    voice, rate, outdir = sys.argv[1], sys.argv[2], sys.argv[3]
    os.makedirs(outdir, exist_ok=True)
    items = json.load(sys.stdin)
    out = []
    for item in items:  # one at a time, with a short pause: the service is free and shouldn't be hammered
        out.append(await tried(item, voice, rate, outdir))
        await asyncio.sleep(0.3)
    json.dump(out, sys.stdout)

asyncio.run(main())
