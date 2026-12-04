#!/usr/bin/env python3
"""Turn the chosen loops into the game's music files.

  master.py <brief.json> <loops_dir> <out_dir> [--lufs -16] [--roll 0.75] [--quality 5]

Expects <loops_dir>/<track>_<seed>.wav and .json from mkloop.py for every
track in the brief. Needs numpy, scipy, soundfile and ffmpeg with libmp3lame.

For each track: match loudness (plain gain, no limiting), wrap the loop with a
copy of its own tail in front and its own head behind, and encode to MP3. The
game loops between loopStart and loopEnd; because the audio either side of
those points is the loop itself, playback stays seamless whatever delay a
browser's MP3 decoder adds. Every file is decoded again and the seam checked.
Writes <out_dir>/<id>.mp3 and <out_dir>/tracks.json."""
import sys, json, subprocess, re, argparse, os, tempfile
import numpy as np, soundfile as sf
from scipy.signal import correlate

ap = argparse.ArgumentParser()
ap.add_argument("brief"); ap.add_argument("loops"); ap.add_argument("out")
ap.add_argument("--lufs", type=float, default=-16.0); ap.add_argument("--roll", type=float, default=0.75)
ap.add_argument("--quality", type=int, default=5); ap.add_argument("--ceiling", type=float, default=-1.5)
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

def loudness(path):
    err = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    m = re.search(r"Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS.*?LRA:\s+(-?[\d.]+) LU.*?Peak:\s+(-?[\d.]+) dBFS", err, re.S)
    return float(m.group(1)), float(m.group(2)), float(m.group(3))

picks = {tid: {"take": f"{tid}_{t['seed']}", "title": t["title"], "world": t.get("world"), "key": t.get("plays_in") or ""} for tid, t in json.load(open(a.brief))["tracks"].items()}
manifest = {"about": "Soundtrack loops. Play each file from loopStart and loop between loopStart and loopEnd (seconds).", "worlds": {}, "tracks": {}}
report = []
for tid, pick in picks.items():
    src = os.path.join(a.loops, pick["take"])
    info = json.load(open(src + ".json"))
    y, sr = sf.read(src + ".wav", always_2d=True); y = y.astype(np.float64)
    n = len(y)
    with tempfile.TemporaryDirectory() as tmp:
        # loudness of the loop as it will be heard: repeating
        twice = os.path.join(tmp, "twice.wav"); sf.write(twice, np.concatenate([y, y]), sr, subtype="PCM_24")
        lufs, lra, tp = loudness(twice)
        gain_db = a.lufs - lufs
        if tp + gain_db > a.ceiling: gain_db = a.ceiling - tp               # never push peaks past the ceiling
        y = y * 10 ** (gain_db / 20)
        roll = int(round(a.roll * sr))
        full = np.concatenate([y[-roll:], y, y[:roll]])
        wav = os.path.join(tmp, "full.wav"); sf.write(wav, full, sr, subtype="PCM_24")
        mp3 = os.path.join(a.out, tid + ".mp3")
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", wav, "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", str(a.quality),
                        "-id3v2_version", "0", "-write_xing", "1", mp3], check=True)
        # --- decode what we shipped and test it the way the game plays it
        back = os.path.join(tmp, "back.wav")
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", mp3, "-c:a", "pcm_f32le", back], check=True)
        d, sr2 = sf.read(back, always_2d=True)
        assert sr2 == sr
        # delay the codec added: best alignment of the decode against the source near the start
        W = 3000                                                              # search +-62 ms
        ref = full[sr:sr * 3].mean(1); seg = d[sr - W:sr * 3 + W].mean(1)
        xc = correlate(seg, ref, mode="valid", method="fft")                  # xc[k] <-> lag k - W
        en = np.sqrt(np.convolve(seg ** 2, np.ones(len(ref)), "valid")) * np.linalg.norm(ref) + 1e-12
        k = int(np.argmax(xc / en)); corr, lag = float(xc[k] / en[k]), k - W
        # seam, as a browser that does NOT compensate that delay would hear it (worst case): loop [roll, roll+n) of the decode
        worst = 0.0
        for off in (0, lag, 1105, 2257):                                     # no delay, ffmpeg's view, and typical LAME delays
            s0 = roll + off
            loop = d[s0:s0 + n]
            wrapped = np.concatenate([loop[-2048:], loop[:2048]]).mean(1)    # the join as played
            natural = d[s0 + n - 2048:s0 + n + 2048].mean(1)                 # what follows in the file (the loop's own head)
            worst = max(worst, float(np.sqrt(((wrapped - natural) ** 2).mean()) / (np.sqrt((natural ** 2).mean()) + 1e-9)))
        lufs2, lra2, tp2 = loudness(mp3)
        kb = os.path.getsize(mp3) / 1024
    key = pick.get("key") or ""
    root = NOTE.index(key.split()[0]) if key else None
    mode = "major" if "major" in key else "minor"
    t = {"file": tid + ".mp3", "title": pick["title"], "loopStart": round(a.roll, 4), "loopEnd": round(a.roll + n / sr, 4),
         "bpm": round(info["bpm"], 2), "bars": info["bars"]}
    if key: t.update({"key": key, "root": root, "mode": mode})
    manifest["tracks"][tid] = t
    if pick.get("world"): manifest["worlds"][str(pick["world"])] = tid
    report.append((tid, pick["take"], round(n / sr, 3), round(gain_db, 2), lufs2, tp2, round(kb), lag, round(corr, 4), round(worst, 4)))

json.dump(manifest, open(os.path.join(a.out, "tracks.json"), "w"), indent=1)
print(f"{'track':8} {'take':12} {'loop s':>8} {'gain dB':>7} {'LUFS':>6} {'peak':>6} {'KiB':>5} {'delay':>6} {'match':>6} {'seam err':>8}")
for r in report: print(f"{r[0]:8} {r[1]:12} {r[2]:8.3f} {r[3]:7.2f} {r[4]:6.1f} {r[5]:6.1f} {r[6]:5d} {r[7]:6d} {r[8]:6.3f} {r[9]:8.4f}")
print("total KiB:", sum(r[6] for r in report))
