"""Score and sound effects, muxed onto the silent picture.

python audio.py PICTURE.mp4 CIPHER.mp3 KENNEY_INTERFACE_DIR OUT.mp4
"""
import json
import re
import subprocess as sp
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

import film as F

SR = 48000
N = F.TOTAL * SR // F.FPS
rng = np.random.default_rng(7)


def load(path):
    raw = sp.check_output(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"])
    return np.frombuffer(raw, "<f4").reshape(-1, 2).astype("f8")


def score(path):
    """Three spans of Cipher on its own bar grid: hush, full groove, final phrase."""
    src = load(path)
    out = np.zeros((N, 2))
    fade = int(0.03 * SR)
    for frame, bar in ((0, 125), (F.BOOM, 96), (13 * 96, 134)):  # film frame, source bar
        a = frame * SR // F.FPS
        s = int((bar * 1.6 + 0.024) * SR)
        lead = min(a, fade)
        take = src[s - lead : s + N - a]
        k = np.linspace(0, 1, lead)[:, None] ** 0.5
        out[a - lead : a] = out[a - lead : a] * k[::-1] + take[:lead] * k
        out[a:] = 0
        out[a : a + len(take) - lead] = take[lead:]
    out[-int(0.9 * SR) :] *= np.linspace(1, 0, int(0.9 * SR))[:, None] ** 1.5
    return out


def band(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], "bp", fs=SR, output="sos"), x)


def boom():
    t = np.arange(int(1.9 * SR)) / SR
    sub = np.sin(2 * np.pi * (38 * t + 7 * (1 - np.exp(-t * 14)))) * np.exp(-t * 2.6)
    dirt = band(rng.normal(size=len(t)), 60, 900) * np.exp(-t * 5) * 1.5
    crack = band(rng.normal(size=len(t)), 1500, 9000) * np.exp(-t * 34) * 1.1
    return np.tanh(1.8 * (sub + dirt + crack))


def whoosh(sec, peak, lo=300, hi=3500):
    t = np.linspace(0, 1, int(sec * SR))
    env = np.where(t < peak, (t / peak) ** 2.4, ((1 - t) / (1 - peak)) ** 1.8)
    return band(rng.normal(size=len(t)), lo, hi) * env


def placer(fx):
    n = len(fx)

    def put(y, frame, db, pan=0.0, at=None):
        """Align the loudest sample (or `at` seconds) with the frame."""
        y = np.asarray(y, "f8")
        y = y if y.ndim == 2 else np.repeat(y[:, None], 2, 1)
        y = y / np.abs(y).max() * 10 ** (db / 20) * [np.sqrt(1 - pan), np.sqrt(1 + pan)]
        k = round(frame * SR / F.FPS) - (int(np.abs(y).max(1).argmax()) if at is None else int(at * SR))
        a, b = max(0, k), min(n, k + len(y))
        fx[a:b] += y[a - k : b - k]

    return put


def main(picture, music, kit, dest):
    fx = np.zeros((N, 2))
    files = {p.stem: p for p in Path(kit).rglob("*.ogg")}
    put = placer(fx)

    def kit_(name):
        return load(files[name])

    for n in range(9):  # checks flooding out
        put(kit_("tick_001"), 4 + 5 * n, -27 + n * 0.5, (-1) ** n * n / 14)
    put(whoosh(0.7, 0.62), F.DIVE + 13, -17)
    put(kit_("confirmation_001"), F.DIVE + 22, -21)
    put(kit_("error_004"), F.SWAP, -15)
    put(whoosh(0.6, 0.5, 200, 2200), F.SURFACE + 6, -20)
    put(kit_("click_003"), F.PRESS + 3, -10, 0.2)
    put(boom(), F.BOOM, -2.5, 0.12, at=0.004)
    s = "landmines check"
    for n in range(len(s)):
        put(kit_(f"click_00{1 + n % 2}"), F.TYPE + (n + 1) * (F.ENTER - 4 - F.TYPE) / len(s), -21 - (n * 5 % 4))
    put(kit_("switch_002"), F.ENTER, -11)
    for n, (start, hit) in enumerate(F.FINDINGS):
        put(whoosh(0.42, 0.5, 400, 4200), start, -21)
        put(kit_("drop_002"), hit, -11, (-0.35, 0.05, 0.4, 0, 0.05)[n])
        put(kit_("switch_006"), hit, -15, (-0.35, 0.05, 0.4, 0, 0.05)[n])
    for n in range(3):
        put(kit_("error_006" if n < 2 else "confirmation_002"), F.FINDINGS[1][0] + 13 + 11 * n, -22, (n - 1) * 0.3)
    put(kit_("minimize_004"), F.FINDINGS[4][0] + 48, -16, 0.3)
    put(whoosh(0.9, 0.5, 200, 2600), F.BOARD + 12, -17)
    for n in range(14):  # rule tiles turning
        put(kit_("tick_001"), F.BOARD + 28 + 7 * n, -25, n / 10 - 0.65)
    for n, t in enumerate(F.FIXES):
        put(kit_("select_002"), t, -15, -0.3)
    put(kit_("confirmation_004"), F.FIXES[-1] + 6, -14)
    for n in range(9):
        put(kit_("tick_001"), F.DONE + 4 + 5 * n, -26, (-1) ** n * n / 14)
    put(whoosh(0.7, 0.5, 200, 2600), F.END, -19)
    put(kit_("drop_002"), F.END + 24, -10, -0.3)
    put(kit_("switch_006"), F.END + 24, -14, -0.3)

    bed = score(music)
    bed *= 10 ** (-17 / 20) / np.sqrt(np.mean(bed**2))
    bed[: F.BOOM * SR // F.FPS] *= 1.8  # the hush sits 12 dB under the groove
    finish(picture, bed + fx, dest)


def finish(picture, mix, dest):
    """Set loudness, limit and mux without touching the picture."""
    mix = mix.astype("<f4").tobytes()
    raw = ["-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-"]
    ln = "loudnorm=I=-14.5:TP=-1.8:LRA=14"
    log = sp.run(["ffmpeg", "-hide_banner", *raw, "-af", ln + ":print_format=json", "-f", "null", "-"], input=mix, capture_output=True).stderr.decode()
    m = json.loads(re.search(r"\{[^{}]*\}", log)[0])
    ln = f"volume={-14.5 - float(m['input_i']):.2f}dB,alimiter=limit=0.70:attack=2:release=60:level=false:latency=true"
    sp.run(["ffmpeg", "-v", "error", "-y", "-i", picture, *raw, "-map", "0:v", "-map", "1:a", "-af", ln, "-ar", str(SR), "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", dest], input=mix, check=True)
    print(m["input_i"], m["input_tp"])


if __name__ == "__main__":
    main(*sys.argv[1:])
