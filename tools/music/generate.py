#!/usr/bin/env python3
"""Generate raw takes for the soundtrack with ACE-Step 1.5, an MIT-licensed
open music model, through a Hugging Face Space that hosts it.

  generate.py <brief.json> <raw_dir> [track ...] [--seed N] [--seconds 104]

Writes <raw_dir>/<track>_<seed>.wav (48 kHz stereo). Without --seed, each track
uses the seed recorded in the brief. The same seed is not guaranteed to give
the same audio if the Space or its hardware changes, which is why the finished
loops are committed rather than rebuilt.

Needs `pip install gradio_client`. The Space runs on ZeroGPU, which meters GPU
time per Hugging Face account: set HF_TOKEN to a read token. The token is only
sent to huggingface.co, to fetch a short-lived credential scoped to this one
Space; that credential is what the Space sees."""
import sys, os, json, time, base64, argparse, urllib.request
from gradio_client import Client

ap = argparse.ArgumentParser()
ap.add_argument("brief"); ap.add_argument("raw"); ap.add_argument("tracks", nargs="*")
ap.add_argument("--seed", type=int); ap.add_argument("--seconds", type=float, default=104)
a = ap.parse_args()
brief = json.load(open(a.brief))
os.makedirs(a.raw, exist_ok=True)

def client():
    req = urllib.request.Request(f"https://huggingface.co/api/spaces/{brief['space']}/jwt")
    if os.environ.get("HF_TOKEN"): req.add_header("Authorization", "Bearer " + os.environ["HF_TOKEN"])
    scoped = json.load(urllib.request.urlopen(req, timeout=30))["accessToken"]
    return Client(brief["space"], verbose=False, headers={"Authorization": "Bearer " + scoped})

for tid in a.tracks or brief["tracks"]:
    t = brief["tracks"][tid]
    seed = a.seed if a.seed is not None else t["seed"]
    out = os.path.join(a.raw, f"{tid}_{seed}.wav")
    if os.path.exists(out): print("have", out); continue
    caption = f"{t['tags']}, {t['bpm']} bpm, {t['key']}"
    for attempt in range(3):
        try:
            t0 = time.time()
            # caption, lyrics, seconds, steps, guidance, seed, reference audio, its strength
            res = client().predict(caption, "[Instrumental]", a.seconds, 8, 7.0, seed, "", 0.8, api_name="/generate")
            open(out, "wb").write(base64.b64decode(res.split(",", 1)[1]))
            print(f"saved {out} in {time.time() - t0:.0f}s"); break
        except Exception as err:
            print(f"{tid}: attempt {attempt + 1} failed: {err}"); time.sleep(8)
