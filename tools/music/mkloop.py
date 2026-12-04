#!/usr/bin/env python3
"""Cut a seamless, bar-aligned loop out of a generated track.

  mkloop.py <in.wav> <out_prefix> [--bpm N] [--min 56] [--max 92] [--skip 6] [--audition 16]

1. Find the track's tempo and beat phase (the model plays to a click, so one
   steady grid fits the whole take; --bpm only says which octave to prefer).
2. Find pairs of bar lines, a whole number of 4-bar phrases apart, where the
   music around one is as close as possible to the music around the other
   (harmony, timbre and level, beat by beat).
3. For the best few pairs, cut the loop and crossfade the audio that follows
   the end cut into the audio that follows the start cut, then measure the
   join: is the spectral change across it any bigger than at the loop's other
   bar lines? Keep the pair that joins best.

Writes <out_prefix>.wav (exactly one loop, 24-bit) and prints one JSON line of
measurements. Needs numpy, librosa and soundfile."""
import sys, json, argparse, warnings
import numpy as np
warnings.filterwarnings("ignore")
import librosa, soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument("inp"); ap.add_argument("out"); ap.add_argument("--bpm", type=float, default=0)
ap.add_argument("--min", type=float, default=56); ap.add_argument("--max", type=float, default=92)
ap.add_argument("--skip", type=float, default=6.0, help="never start the loop in the first N seconds (intro)")
ap.add_argument("--xfade-beats", type=float, default=1.0); ap.add_argument("--audition", type=int, default=16)
a = ap.parse_args()

def onset_env(mono, sr, hp=240):
    o = librosa.onset.onset_strength(y=mono, sr=sr, hop_length=hp, n_fft=1024)
    o = np.maximum(0, o - np.median(o)); return o, hp / sr
def comb(o, dt, bpm_lo, bpm_hi, step=0.01, dur=None):
    """Best steady beat grid in a tempo range: returns (score, bpm, phase_s). Score = mean onset strength on the grid / mean onset strength overall."""
    n = len(o); dur = dur or n * dt; base = o.mean() + 1e-9
    best = (-1, 0, 0)
    os_ = np.convolve(o, np.hanning(5) / np.hanning(5).sum(), "same")      # ~±5 ms tolerance
    for bpm in np.arange(bpm_lo, bpm_hi + 1e-9, step):
        T = 60 / bpm; nb = int(dur / T) - 1
        ph = np.arange(0, T, 0.004)
        idx = ((ph[:, None] + T * np.arange(nb)[None, :]) / dt).round().astype(int)
        idx = np.clip(idx, 0, n - 1)
        sc = os_[idx].mean(axis=1) / base
        i = int(sc.argmax())
        if sc[i] > best[0]: best = (float(sc[i]), float(bpm), float(ph[i]))
    return best


y, sr = sf.read(a.inp, always_2d=True); y = y.astype(np.float32)
mono = y.mean(axis=1)
# usable music ends where the level last sits near the body of the track (a fade-out is not loop material)
fr = librosa.feature.rms(y=mono, frame_length=int(2 * sr), hop_length=int(0.25 * sr))[0]
db = 20 * np.log10(fr + 1e-9); body = np.median(db[db > db.max() - 20])
ok = np.where(db > body - 5)[0]
music_end = min(len(mono), int(ok[-1] * 0.25 * sr)) - int(0.5 * sr)

# --- a steady beat grid. The model plays to a click, so one tempo and one phase describe the whole track:
#     take the (tempo, phase) whose grid collects the most onset energy.
o_env, o_dt = onset_env(mono[:music_end], sr)
sc, bpm, phase = comb(o_env, o_dt, 60, 180, 0.05)
sc, bpm, phase = comb(o_env, o_dt, bpm - 0.3, bpm + 0.3, 0.005)
if a.bpm:                                                  # same pulse, in the octave that was asked for
    mult = min((0.5, 1, 2), key=lambda m: abs(np.log(bpm * m / a.bpm)))
    if mult != 1: sc, bpm, phase = comb(o_env, o_dt, bpm * mult - 0.02, bpm * mult + 0.02, 0.005)
T = 60 / bpm
grid = phase + T * np.arange(int((music_end / sr - phase) / T))
grid = grid[(grid > 0.05) & (grid < music_end / sr - 0.05)]
y22 = librosa.resample(mono[:music_end], orig_sr=sr, target_sr=22050)
# how tight is the playing? distance from each strong onset to the nearest 16th of the grid
pk = librosa.util.peak_pick(o_env, pre_max=8, post_max=8, pre_avg=40, post_avg=40, delta=float(o_env.std()), wait=10) * o_dt
drift = float(np.median(np.abs(((pk - phase) / (T / 4) + 0.5) % 1 - 0.5) * (T / 4))) if len(pk) else 0

# --- which beat of the bar is "one": the phase whose beats carry the most low-end punch
S = np.abs(librosa.stft(mono[:music_end], n_fft=2048, hop_length=512)); f = librosa.fft_frequencies(sr=sr, n_fft=2048)
low_on = np.maximum(0, np.diff(S[f < 150].sum(axis=0), prepend=0)); lt = librosa.frames_to_time(np.arange(len(low_on)), sr=sr, hop_length=512)
punch = np.interp(grid, lt, np.convolve(low_on, np.ones(3), "same"))
down = int(np.argmax([punch[p::4].mean() for p in range(4)]))

# --- beat-synchronous timbre + harmony features
hop = 512
C = librosa.feature.chroma_cqt(y=y22, sr=22050, hop_length=hop)
M = librosa.feature.mfcc(y=y22, sr=22050, hop_length=hop, n_mfcc=13)[1:]
E = librosa.feature.rms(y=y22, frame_length=2048, hop_length=hop)
bf = librosa.time_to_frames(grid, sr=22050, hop_length=hop)
sync = lambda X: librosa.util.sync(X, bf, aggregate=np.mean)[:, 1:len(grid)]
Cb, Mb, Eb = sync(C), sync(M), 20 * np.log10(sync(E) + 1e-6)
Cb = Cb / (np.linalg.norm(Cb, axis=0, keepdims=True) + 1e-9)
Mb = (Mb - Mb.mean(axis=1, keepdims=True)) / (Mb.std(axis=1, keepdims=True) + 1e-9)
nb = Cb.shape[1]

def ctx_dist(i, j, n=8):
    """How different is the music in the n beats either side of beat i from the n beats either side of beat j?"""
    d = 0.0
    for off in range(-n, n):
        p, q = i + off, j + off
        if p < 0 or q >= nb: return 9.0
        d += (1 - float(Cb[:, p] @ Cb[:, q])) + 0.12 * float(np.linalg.norm(Mb[:, p] - Mb[:, q])) / np.sqrt(12) + 0.02 * abs(Eb[0, p] - Eb[0, q])
    return d / (2 * n)

cands = []
for start in range(down, nb, 4):                          # bar lines only
    if grid[start] < a.skip: continue
    for bars in range(8, 80, 4):                          # whole 4-bar phrases
        end = start + bars * 4
        if end + 8 >= nb: break
        L = grid[end] - grid[start]
        if L < a.min or L > a.max: continue
        d = ctx_dist(start, end)
        phrase_bonus = 0.03 if bars % 16 == 0 else (0.015 if bars % 8 == 0 else 0)
        cands.append((d - phrase_bonus - 0.0006 * L, d, start, end, bars, L))
if not cands: sys.exit("no loop candidates (track too short?)")
cands.sort()

hp = 96                                                    # onset resolution for alignment: 2 ms at 48 kHz
def onsets(c):
    seg = mono[max(0, c - int(2 * T * sr)):c + int(4 * T * sr)]
    return librosa.onset.onset_strength(y=seg, sr=sr, hop_length=hp, n_fft=1024)

def render(start, end, bars):
    """Cut the loop [start, end) and crossfade the audio after the end cut into the audio after the start cut.
    Returns the audio and measurements of the join."""
    s0, e0 = int(round(grid[start] * sr)), int(round(grid[end] * sr))
    # land both cuts on the same spot in the rhythm: slide the end cut until the onsets around it line up with those around the start
    oa, ob = onsets(s0), onsets(e0)
    n = min(len(oa), len(ob)); oa, ob = oa[:n] - oa[:n].mean(), ob[:n] - ob[:n].mean()
    maxlag = int(0.04 * sr / hp)
    def xc(l):
        u, v = (oa[:n - l], ob[l:]) if l >= 0 else (oa[-l:], ob[:n + l])
        return float(u @ v / (np.linalg.norm(u) * np.linalg.norm(v) + 1e-9))
    lag = max(range(-maxlag, maxlag + 1), key=xc)
    onset_corr, align_ms = xc(lag), lag * hp / sr * 1000
    if onset_corr < 0.4: lag, align_ms = 0, 0.0            # nothing rhythmic to line up; trust the grid
    e0 = e0 + lag * hp
    beats_x = a.xfade_beats if onset_corr >= 0.6 else 2 * a.xfade_beats     # soft material takes a longer blend
    X = int(round(beats_x * T * sr))
    A, B = y[e0:e0 + X], y[s0:s0 + X]                      # outgoing tail, incoming head
    r = float(np.clip(np.corrcoef(A.mean(1), B.mean(1))[0, 1], 0, 1))
    t = np.linspace(0, 1, X, dtype=np.float32)[:, None]
    ga, gb = np.cos(t * np.pi / 2), np.sin(t * np.pi / 2)
    out = y[s0:e0].copy()
    out[:X] = (A * ga + B * gb) / np.sqrt(1 + 2 * r * ga * gb)              # constant power whatever the correlation
    # how good is the join? compare the spectral change across the wrap with the change at the loop's other bar lines
    m2 = np.concatenate([out, out[:int(2 * sr)]]).mean(1)
    Sw = librosa.feature.melspectrogram(y=m2, sr=sr, n_fft=2048, hop_length=512, n_mels=64)
    flux = np.sqrt((np.diff(librosa.power_to_db(Sw + 1e-9), axis=1) ** 2).mean(axis=0))
    at = lambda tt: float(flux[max(0, int(tt * sr / 512) - 3):int(tt * sr / 512) + 4].max())
    barlines = np.array([at(kb * 4 * T) for kb in range(1, bars)])
    seam = at(len(out) / sr)
    m = {"start_s": round(s0 / sr, 2), "end_s": round(e0 / sr, 2), "loop_s": round(len(out) / sr, 4), "bars": bars, "xfade_s": round(X / sr, 3), "xfade_corr": round(r, 2),
         "seam_flux": round(seam, 2), "bar_flux_med": round(float(np.median(barlines)), 2),
         "seam_rank": round(float((barlines < seam).mean()), 2),          # 0.5 = an ordinary bar line, 1.0 = the biggest jump in the loop
         "onset_corr": round(onset_corr, 2), "align_ms": round(align_ms, 1)}
    return out, m

# Audition the most promising cuts and keep the one that joins best.
best = None
for score, d, start, end, bars, L in cands[:a.audition]:
    out, m = render(start, end, bars)
    q = d + 0.10 * m["seam_rank"] - 0.10 * m["onset_corr"] - 0.0006 * L
    if best is None or q < best[0]: best = (q, d, out, m)
q, d, out, m = best
sf.write(a.out + ".wav", out, sr, subtype="PCM_24")
info = {"file": a.out + ".wav", "bpm": round(bpm, 3), "comb": round(sc, 1), **m, "ctx_dist": round(d, 4),
        "grid_drift_ms": round(drift * 1000, 1), "music_end_s": round(music_end / sr, 1), "downbeat_phase": down, "candidates": len(cands)}
print(json.dumps(info))
