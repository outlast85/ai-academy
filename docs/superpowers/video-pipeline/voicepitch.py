#!/usr/bin/env python3
"""Estimate the narrator's median F0 (pitch) of a video's speech.
Female voices typically ~165-255 Hz, male ~85-155 Hz.
Usage: voicepitch.py video.mp4 [start_sec] [dur_sec]"""
import subprocess, sys, tempfile, wave
import numpy as np

FF = "ffmpeg"
SR = 16000

def load(path, start, dur):
    with tempfile.NamedTemporaryFile(suffix=".wav") as t:
        subprocess.run(
            [FF, "-hide_banner", "-loglevel", "error", "-ss", str(start), "-t", str(dur),
             "-i", path, "-ac", "1", "-ar", str(SR), "-y", t.name],
            check=True)
        with wave.open(t.name) as w:
            raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0

def f0_of_window(x):
    x = x - x.mean()
    if np.sqrt((x ** 2).mean()) < 0.02:  # too quiet: not speech
        return None
    ac = np.correlate(x, x, "full")[len(x) - 1:]
    lo, hi = SR // 300, SR // 70  # 70-300 Hz plausible F0 band
    if hi >= len(ac):
        return None
    seg = ac[lo:hi]
    peak = np.argmax(seg) + lo
    if ac[peak] < 0.3 * ac[0]:  # weak periodicity: unvoiced/music
        return None
    return SR / peak

def main():
    path = sys.argv[1]
    start = float(sys.argv[2]) if len(sys.argv) > 2 else 45
    dur = float(sys.argv[3]) if len(sys.argv) > 3 else 90
    audio = load(path, start, dur)
    win = int(SR * 0.05)
    f0s = []
    for i in range(0, len(audio) - win, win):
        f0 = f0_of_window(audio[i:i + win])
        if f0:
            f0s.append(f0)
    if len(f0s) < 20:
        print("UNRELIABLE: too few voiced windows", len(f0s))
        return
    med = float(np.median(f0s))
    label = "FEMALE-range" if med >= 165 else ("MALE-range" if med <= 155 else "AMBIGUOUS")
    print(f"{path}: median F0 = {med:.0f} Hz over {len(f0s)} voiced windows -> {label}")

main()
