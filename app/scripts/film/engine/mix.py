"""Mix a commercial's sound from a JSON cue sheet into stems and delivery masters.

Cue sheet (times in seconds, gains in dB):
{
  "sr": 48000, "duration_s": 42.0,
  "vo":    [{"file": "vo/l01.wav", "t": 1.20, "gain_db": 0}],
  "music": [{"file": "music/bed.mp3", "t": 0.0, "gain_db": -3, "trim_in_s": 0, "fade_in_s": 0, "fade_out_s": 1.5}],
  "sfx":   [{"file": "sfx/tap.mp3", "t": 3.40, "gain_db": -8, "pan": -0.3, "fade_out_s": 0.05}],
  "amb":   [{"file": "sfx/room.mp3", "t": 0.0, "gain_db": -20, "fade_in_s": 0.5, "fade_out_s": 0.5}],
  "duck":  {"depth_db": -9, "attack_s": 0.08, "release_s": 0.45},
  "targets": [{"name": "web", "lufs": -14.0, "true_peak_db": -1.0},
              {"name": "broadcast", "lufs": -23.0, "true_peak_db": -2.0}]
}
Usage: python mix.py cues.json out_dir
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from pedalboard import Compressor, HighpassFilter, PeakFilter, Pedalboard
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, resample_poly, sosfiltfilt


def load(path, sr):
    """Decode any audio file to float32 stereo at `sr` through ffmpeg."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(sr), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).copy()


def db(gain_db):
    return 10.0 ** (gain_db / 20.0)


def fade(x, sr, fade_in_s=0.0, fade_out_s=0.0):
    """Equal-power fades; a 3 ms floor on both ends removes clicks from hard-cut generations."""
    n_in, n_out = max(int(fade_in_s * sr), int(0.003 * sr)), max(int(fade_out_s * sr), int(0.003 * sr))
    n_in, n_out = min(n_in, len(x)), min(n_out, len(x))
    x[:n_in] *= np.sin(np.linspace(0, np.pi / 2, n_in))[:, None] ** 2
    x[len(x) - n_out:] *= np.cos(np.linspace(0, np.pi / 2, n_out))[:, None] ** 2
    return x


def pan(x, position):
    """Constant-power pan of a stereo signal, position -1 (left) to 1 (right)."""
    angle = (position + 1) * np.pi / 4
    mono = x.mean(axis=1)
    return np.stack([mono * np.cos(angle), mono * np.sin(angle)], axis=1) * np.sqrt(2)


def de_ess(x, sr, threshold_db=-28.0, max_cut_db=-6.0):
    """Split-band de-esser: only the 5-10 kHz band is turned down, and only while it is hot.
    Zero-phase filtering lets the untouched rest recombine without phase smear."""
    sos = butter(4, [5000, 10000], btype="bandpass", fs=sr, output="sos")
    band = sosfiltfilt(sos, x, axis=0)
    power = sosfiltfilt(butter(2, 40, fs=sr, output="sos"), band.mean(axis=1) ** 2)
    env = np.sqrt(np.maximum(power, 0.0) + 1e-12)
    over = 20 * np.log10(env + 1e-12) - threshold_db
    cut_db = np.clip(-over * 0.6, max_cut_db, 0.0)
    return x - band + band * db(cut_db)[:, None]


def vo_chain(x, sr):
    """Dialogue polish for generated VO: rumble out, sibilance tamed, gentle levelling, a touch of presence."""
    x = de_ess(x, sr)
    board = Pedalboard([
        HighpassFilter(cutoff_frequency_hz=85),
        Compressor(threshold_db=-20, ratio=2.5, attack_ms=6, release_ms=90),
        PeakFilter(cutoff_frequency_hz=3800, gain_db=1.2, q=0.9),
    ])
    return board(x.T, sr).T


def place(bus, clip, t, sr):
    start = int(round(t * sr))
    if start >= len(bus):
        return
    end = min(len(bus), start + len(clip))
    bus[start:end] += clip[: end - start]


def build_bus(entries, sr, length, kind):
    bus = np.zeros((length, 2), np.float32)
    for e in entries:
        x = load(e["file"], sr)
        if e.get("trim_in_s"):
            x = x[int(e["trim_in_s"] * sr):]
        if e.get("length_s"):
            x = x[: int(e["length_s"] * sr)]
        if kind == "vo":
            x = vo_chain(x, sr)
        x = fade(x, sr, e.get("fade_in_s", 0.0), e.get("fade_out_s", 0.0))
        if "pan" in e:
            x = pan(x, e["pan"])
        if e.get("gain_points"):
            # timeline automation in dB, interpolated linearly between [time, dB] points
            times = e["t"] + np.arange(len(x)) / sr
            pts = np.array(e["gain_points"], float)
            x = x * db(np.interp(times, pts[:, 0], pts[:, 1]))[:, None]
        place(bus, x * db(e.get("gain_db", 0.0)), e["t"], sr)
    return bus


def duck_envelope(vo, sr, depth_db, attack_s, release_s):
    """Music gain that dips by `depth_db` while the VO speaks, with musical attack and release."""
    level = np.abs(vo.mean(axis=1))
    win = int(0.03 * sr)
    rms = np.sqrt(np.convolve(level ** 2, np.ones(win) / win, mode="same"))
    speaking = (20 * np.log10(rms + 1e-9) > -45).astype(np.float32)
    target = np.where(speaking > 0, db(depth_db), 1.0).astype(np.float32)
    env = np.empty_like(target)
    a, r = np.exp(-1 / (attack_s * sr)), np.exp(-1 / (release_s * sr))
    g = 1.0
    for i, tv in enumerate(target):
        coef = a if tv < g else r
        g = coef * g + (1 - coef) * tv
        env[i] = g
    return env


def true_peak_db(x, sr):
    up = resample_poly(x, 4, 1, axis=0)
    return 20 * np.log10(np.abs(up).max() + 1e-12)


def limit(x, sr, ceiling_db, lookahead_ms=5.0, release_ms=120.0):
    """Look-ahead true-peak limiter. JUCE's Limiter (pedalboard) adds make-up gain, so it cannot
    hold a ceiling; this one only ever turns down. Peaks are found on the 4x oversampled signal;
    the forward minimum plus a backward average of the same length guarantees the gain has
    reached its target by the time the peak arrives, with a smooth ramp instead of a click."""
    n = max(1, int(lookahead_ms * sr / 1000))
    up = np.abs(resample_poly(x, 4, 1, axis=0)).max(axis=1)
    peak = up[: len(x) * 4].reshape(-1, 4).max(axis=1)
    peak = np.pad(peak, (0, len(x) - len(peak)), mode="edge")
    needed = np.minimum(1.0, db(ceiling_db) / np.maximum(peak, 1e-9))
    ahead = minimum_filter1d(needed, size=n + 1, origin=-(n // 2), mode="nearest")
    gain = uniform_filter1d(ahead, size=n + 1, origin=n // 2, mode="nearest")
    rel = np.exp(-1.0 / (release_ms * sr / 1000))
    out, cur = np.empty_like(gain), 1.0
    for i, v in enumerate(gain):
        cur = v if v < cur else rel * cur + (1 - rel) * v
        out[i] = cur
    return x * out[:, None]


def master(mix, sr, lufs, tp_db):
    """Glue, then gain to the loudness target, then the true-peak limiter; the pre-limiter gain is
    corrected and the chain re-run until loudness lands within 0.2 LU and the peak holds."""
    glue = Pedalboard([Compressor(threshold_db=-14, ratio=1.4, attack_ms=30, release_ms=250)])
    glued = glue(mix.T, sr).T
    meter = pyln.Meter(sr)
    gain_db = lufs - meter.integrated_loudness(glued)
    for _ in range(6):
        x = limit(glued * db(gain_db), sr, tp_db - 0.3)
        error = lufs - meter.integrated_loudness(x)
        if abs(error) < 0.2:
            break
        gain_db += error
    return x.astype(np.float32)


def main(cue_path, out_dir):
    cues = json.loads(Path(cue_path).read_text())
    sr, out = cues.get("sr", 48000), Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    length = int(round(cues["duration_s"] * sr))
    stems = {k: build_bus(cues.get(k, []), sr, length, k) for k in ("vo", "music", "sfx", "amb")}
    d = cues.get("duck", {})
    stems["music"] *= duck_envelope(stems["vo"], sr, d.get("depth_db", -9), d.get("attack_s", 0.08), d.get("release_s", 0.45))[:, None]
    for name, x in stems.items():
        sf.write(out / f"stem_{name}.wav", x, sr, subtype="PCM_24")
    mix = sum(stems.values())
    meter = pyln.Meter(sr)
    for target in cues.get("targets", [{"name": "web", "lufs": -14.0, "true_peak_db": -1.0}]):
        m = master(mix.copy(), sr, target["lufs"], target["true_peak_db"])
        wav = out / f"mix_{target['name']}.wav"
        sf.write(wav, m, sr, subtype="PCM_24")
        print(f"{target['name']}: {meter.integrated_loudness(m):.1f} LUFS, true peak {true_peak_db(m, sr):.1f} dBTP -> {wav}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
