#!/usr/bin/env python3
"""Measure a generated track, for choosing between takes without relying on one pair of ears.

  analyze.py <audio> [--prompt "the text it was generated from"] [--png out.png] [--json out.json] [--no-ml]

Reports loudness (EBU R128), level over time, silence, tempo and pulse, key,
spectral balance and stereo width. Unless --no-ml is given it also runs two
open models from Hugging Face: an AudioSet tagger (what does it sound like,
and is there any voice in it?) and CLAP (how close is it to the prompt?).
--png draws a spectrogram with the level curve underneath.
Needs numpy, librosa, soundfile, matplotlib, ffmpeg; torch + transformers for the models."""
import sys, json, subprocess, re, argparse, warnings
import numpy as np
warnings.filterwarnings("ignore")
import librosa, soundfile as sf

ap = argparse.ArgumentParser(); ap.add_argument("audio"); ap.add_argument("--prompt", default=""); ap.add_argument("--png"); ap.add_argument("--json"); ap.add_argument("--no-ml", action="store_true")
a = ap.parse_args()

y, sr = sf.read(a.audio, always_2d=True)          # (n, ch)
mono = y.mean(axis=1).astype(np.float32)
dur = len(mono) / sr
R = {"file": a.audio, "duration": round(dur, 2), "sr": sr, "channels": y.shape[1]}

# --- levels
R["peak_dbfs"] = round(20 * np.log10(np.abs(y).max() + 1e-9), 2)
eb = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", a.audio, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
m = re.search(r"Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS.*?LRA:\s+(-?[\d.]+) LU.*?Peak:\s+(-?[\d.]+) dBFS", eb, re.S)
if m: R["lufs"], R["lra"], R["true_peak"] = float(m.group(1)), float(m.group(2)), float(m.group(3))
if y.shape[1] == 2:
    mid, side = (y[:, 0] + y[:, 1]) / 2, (y[:, 0] - y[:, 1]) / 2
    R["stereo_width"] = round(float(np.sqrt((side ** 2).mean()) / (np.sqrt((mid ** 2).mean()) + 1e-9)), 3)
    R["lr_corr"] = round(float(np.corrcoef(y[:, 0], y[:, 1])[0, 1]), 3)

# --- energy over time (4 s windows), silence, clicks
win = int(4 * sr)
prof = [float(20 * np.log10(np.sqrt((mono[i:i + win] ** 2).mean()) + 1e-9)) for i in range(0, len(mono) - win + 1, win)]
R["rms_profile_db"] = [round(p, 1) for p in prof]
fr = librosa.feature.rms(y=mono, frame_length=2048, hop_length=512)[0]
db = 20 * np.log10(fr + 1e-9)
R["silent_frac"] = round(float((db < -55).mean()), 4)
t = librosa.frames_to_time(np.arange(len(db)), sr=sr, hop_length=512)
loud = np.where(db > -45)[0]
R["lead_silence_s"] = round(float(t[loud[0]]), 2) if len(loud) else dur
R["tail_silence_s"] = round(float(dur - t[loud[-1]]), 2) if len(loud) else dur
d = np.abs(np.diff(mono)); R["max_sample_jump"] = round(float(d.max()), 3)

# --- rhythm
y22 = librosa.resample(mono, orig_sr=sr, target_sr=22050)
oenv = librosa.onset.onset_strength(y=y22, sr=22050)
tempo, beats = librosa.beat.beat_track(onset_envelope=oenv, sr=22050)
tempo = float(np.atleast_1d(tempo)[0])
bt = librosa.frames_to_time(beats, sr=22050)
ibi = np.diff(bt)
R["tempo_bpm"] = round(tempo, 1)
R["beats"] = int(len(bt))
R["beat_jitter"] = round(float(ibi.std() / (ibi.mean() + 1e-9)), 3) if len(ibi) > 4 else None
# how strongly the onset envelope repeats at the beat period (0..1): "does it have a pulse"
ac = librosa.autocorrelate(oenv - oenv.mean(), max_size=len(oenv) // 2)
lag = int(round(60 / tempo * 22050 / 512)) if tempo > 0 else 0
R["pulse_clarity"] = round(float(ac[lag] / (ac[0] + 1e-9)), 3) if 0 < lag < len(ac) else None

# --- tonality
chroma = librosa.feature.chroma_cqt(y=librosa.effects.harmonic(y22), sr=22050).mean(axis=1)
maj = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]); mnr = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
best = max(((np.corrcoef(np.roll(p, i), chroma)[0, 1], names[i] + (" major" if p is maj else " minor")) for i in range(12) for p in (maj, mnr)))
R["key"] = best[1]; R["key_conf"] = round(float(best[0]), 3)

# --- spectrum
S = np.abs(librosa.stft(mono, n_fft=4096, hop_length=1024)) ** 2
f = librosa.fft_frequencies(sr=sr, n_fft=4096)
tot = S.sum() + 1e-12
bands = {"sub<60": (0, 60), "bass60-250": (60, 250), "lowmid250-2k": (250, 2000), "highmid2k-6k": (2000, 6000), "air>6k": (6000, 1e9)}
R["bands_pct"] = {k: round(float(S[(f >= lo) & (f < hi)].sum() / tot * 100), 1) for k, (lo, hi) in bands.items()}
R["centroid_hz"] = int(librosa.feature.spectral_centroid(S=np.sqrt(S), freq=f).mean())
R["rolloff95_hz"] = int(librosa.feature.spectral_rolloff(S=np.sqrt(S), freq=f, roll_percent=0.95).mean())

# --- learned taggers
if not a.no_ml:
    import torch
    from transformers import ASTFeatureExtractor, ASTForAudioClassification, ClapModel, ClapProcessor
    y16 = librosa.resample(mono, orig_sr=sr, target_sr=16000)
    fe = ASTFeatureExtractor.from_pretrained("MIT/ast-finetuned-audioset-10-10-0.4593")
    ast = ASTForAudioClassification.from_pretrained("MIT/ast-finetuned-audioset-10-10-0.4593").eval()
    probs = []
    for s in range(0, max(1, len(y16) - 160000 + 1), 160000):
        with torch.no_grad():
            lg = ast(**fe(y16[s:s + 160000], sampling_rate=16000, return_tensors="pt")).logits[0]
        probs.append(torch.sigmoid(lg).numpy())
    P = np.array(probs); lab = ast.config.id2label
    mean = P.mean(axis=0); top = np.argsort(-mean)[:10]
    R["tags"] = {lab[i]: round(float(mean[i]), 3) for i in top}
    vocal = [i for i, n in lab.items() if any(k in n.lower() for k in ("speech", "singing", "vocal", "choir", "rapping", "humming", "chant", "yodel", "narration", "conversation", "a capella"))]
    R["vocal_max"] = {lab[i]: round(float(P[:, i].max()), 3) for i in sorted(vocal, key=lambda i: -P[:, i].max())[:4]}

    y48 = librosa.resample(mono, orig_sr=sr, target_sr=48000) if sr != 48000 else mono
    cp = ClapProcessor.from_pretrained("laion/clap-htsat-unfused"); clap = ClapModel.from_pretrained("laion/clap-htsat-unfused").eval()
    probes = ["calm relaxing ambient music", "energetic driving fast electronic music", "dark tense suspenseful music", "happy playful upbeat music",
              "mysterious atmospheric synth music", "singing voice with lyrics", "instrumental electronic music with no vocals", "distorted noisy harsh low quality audio",
              "clean polished professional studio production", "video game puzzle soundtrack", "synthwave", "drum and bass", "glitchy electronic music", "ethereal floating spacious music"]
    texts = ([a.prompt] if a.prompt else []) + probes
    segs = [y48[s:s + 480000] for s in range(0, max(1, len(y48) - 480000 + 1), 480000)]
    with torch.no_grad():
        out = clap(**cp(text=texts, audio=segs, sampling_rate=48000, return_tensors="pt", padding=True))
    ae = torch.nn.functional.normalize(out.audio_embeds, dim=-1).mean(0, keepdim=True)
    ae = torch.nn.functional.normalize(ae, dim=-1); te = torch.nn.functional.normalize(out.text_embeds, dim=-1)
    sim = (ae @ te.T)[0].numpy()
    R["clap"] = {tx[:60]: round(float(s), 3) for tx, s in sorted(zip(texts, sim), key=lambda p: -p[1])}
    if a.prompt: R["clap_prompt"] = round(float(sim[0]), 3)

if a.png:
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    M = librosa.power_to_db(librosa.feature.melspectrogram(y=mono, sr=sr, n_fft=4096, hop_length=1024, n_mels=160, fmax=16000), ref=np.max)
    fig, ax = plt.subplots(2, 1, figsize=(16, 7), gridspec_kw={"height_ratios": [3, 1]})
    librosa.display.specshow(M, sr=sr, hop_length=1024, x_axis="time", y_axis="mel", fmax=16000, ax=ax[0], cmap="magma"); ax[0].set_title(a.audio.split("/")[-1])
    ax[1].plot(np.arange(len(db)) * 512 / sr, db, lw=0.6); ax[1].set_ylim(-60, 0); ax[1].set_xlim(0, dur); ax[1].vlines(bt, -60, -52, color="r", lw=0.4); ax[1].set_ylabel("RMS dBFS")
    plt.tight_layout(); plt.savefig(a.png, dpi=70); plt.close()
if a.json: json.dump(R, open(a.json, "w"), indent=1)
print(json.dumps(R, indent=1))
