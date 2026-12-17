#!/usr/bin/env python3
"""
SoundSeekers 2.0 — Spatial Audio & Creature Localisation Acoustic Analyzer
and Comparison Sample Generator (Development-only tool for Assignment 6A).

Reads existing production recordings directly from docs/audio_sfx.pack.bin
and docs/audio_sfx.pack.json in read-only mode, decodes via FFmpeg, measures
acoustic characteristics, evaluates exact engine/spatial-audio.js
HeadShadowPanner biquad/ITD/ILD/distance filtering across all 7 creatures,
and optionally renders un-renormalized stereo comparison WAV samples.
"""

import argparse
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
import wave

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS_DIR = os.path.join(REPO_ROOT, "docs")
DEFAULT_SAMPLES_DIR = os.path.join(REPO_ROOT, "dev-tools", "spatial-samples")

CREATURE_ORDER = ["cricket", "frog", "chime", "owl", "puffin", "fox", "bee"]

EIGHT_DIRECTIONS = [
    ("ahead", 0),
    ("front_right", 45),
    ("right", 90),
    ("rear_right", 135),
    ("behind", 180),
    ("rear_left", -135),
    ("left", -90),
    ("front_left", -45),
]


def load_sfx_pack_bytes(docs_dir=DOCS_DIR):
    idx_path = os.path.join(docs_dir, "audio_sfx.pack.json")
    bin_path = os.path.join(docs_dir, "audio_sfx.pack.bin")
    with open(idx_path, "r", encoding="utf-8") as f:
        idx = json.load(f)
    with open(bin_path, "rb") as f:
        raw_bin = f.read()
    clips = {}
    for cid, span in idx["entries"].items():
        off, length = int(span[0]), int(span[1])
        clips[cid] = raw_bin[off : off + length]
    return clips


def probe_clip_metadata(raw_bytes):
    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "a:0",
                "-show_entries",
                "stream=codec_name,sample_rate,channels,bit_rate,duration",
                "-of",
                "json",
                tmp_path,
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        info = json.loads(res.stdout)
        st = info["streams"][0]
        return {
            "codec": st.get("codec_name", "unknown"),
            "sample_rate": int(st.get("sample_rate", 44100)),
            "channels": int(st.get("channels", 1)),
            "bit_rate": int(st.get("bit_rate", 0)) if st.get("bit_rate") else 0,
            "probed_duration_s": float(st.get("duration", 0.0)),
        }
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass


def decode_to_mono_float32(raw_bytes, sample_rate=44100):
    res = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            "pipe:0",
            "-ac",
            "1",
            "-ar",
            str(sample_rate),
            "-f",
            "f32le",
            "pipe:1",
        ],
        input=raw_bytes,
        capture_output=True,
        check=True,
    )
    count = len(res.stdout) // 4
    return list(struct.unpack(f"<{count}f", res.stdout[: count * 4]))


def compute_buffer_norm_gain(samples):
    """Exact port of engine/spatial-audio.js computeBufferNormGain."""
    if not samples:
        return 1.0
    peak = 0.0
    sum_sq = 0.0
    active = 0
    for v in samples:
        if not math.isfinite(v):
            continue
        s = abs(v)
        if s > peak:
            peak = s
        if s > 0.01:
            sum_sq += s * s
            active += 1
    if active == 0:
        return 1.0
    act_rms = math.sqrt(sum_sq / active)
    if act_rms <= 1e-5:
        return 1.0
    gain = min(1.6, max(0.5, 0.15 / act_rms))
    if peak > 0.0 and gain * peak > 0.95:
        gain = 0.95 / peak
    return gain


def to_dbfs(val):
    if val <= 1e-12:
        return -120.0
    return 20.0 * math.log10(val)


def fft_radix2(x):
    """Iterative Cooley-Tukey radix-2 FFT in pure Python."""
    n = len(x)
    a = [complex(v, 0.0) for v in x]
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            a[i], a[j] = a[j], a[i]
    length = 2
    while length <= n:
        ang = -2.0 * math.pi / length
        wlen = complex(math.cos(ang), math.sin(ang))
        half = length >> 1
        for i in range(0, n, length):
            w = 1.0 + 0.0j
            for k in range(half):
                u = a[i + k]
                v = a[i + k + half] * w
                a[i + k] = u + v
                a[i + k + half] = u - v
                w *= wlen
        length <<= 1
    return a


def compute_spectrum(samples, sample_rate=44100, win_size=4096):
    """Welch-averaged Hann-windowed power spectrum."""
    hop = win_size // 2
    n = len(samples)
    if n < win_size:
        padded = samples + [0.0] * (win_size - n)
        starts = [0]
    else:
        padded = samples
        starts = list(range(0, n - win_size + 1, hop))
    hann = [0.5 * (1.0 - math.cos(2.0 * math.pi * i / (win_size - 1))) for i in range(win_size)]
    half = win_size // 2
    power = [0.0] * (half + 1)
    for st in starts:
        seg = [padded[st + i] * hann[i] for i in range(win_size)]
        spec = fft_radix2(seg)
        for k in range(half + 1):
            c = spec[k]
            power[k] += (c.real * c.real + c.imag * c.imag)
    inv = 1.0 / max(1, len(starts))
    power = [p * inv for p in power]
    freqs = [k * sample_rate / win_size for k in range(half + 1)]
    return freqs, power


def analyze_creature_signal(samples, sample_rate=44100):
    n = len(samples)
    dur_s = n / sample_rate
    peak = max((abs(v) for v in samples), default=0.0)
    clip_count = sum(1 for v in samples if abs(v) >= 0.999)
    rms_all = math.sqrt(sum(v * v for v in samples) / max(1, n))
    active_sq = [v * v for v in samples if abs(v) > 0.01]
    rms_active = math.sqrt(sum(active_sq) / max(1, len(active_sq))) if active_sq else 0.0
    crest_db = to_dbfs(peak) - to_dbfs(rms_active) if rms_active > 1e-9 else 0.0

    # Leading & trailing silence below -45 dBFS (~0.00562)
    sil_thresh = 10.0 ** (-45.0 / 20.0)
    first_active = next((i for i, v in enumerate(samples) if abs(v) >= sil_thresh), n)
    last_active = next((i for i in range(n - 1, -1, -1) if abs(samples[i]) >= sil_thresh), -1)
    lead_sil_ms = (first_active / sample_rate) * 1000.0
    trail_sil_ms = ((n - 1 - last_active) / sample_rate) * 1000.0 if last_active >= 0 else dur_s * 1000.0

    # Burst / repetition envelope analysis (20 ms RMS frames)
    frame_len = max(1, int(sample_rate * 0.02))
    frame_rms = []
    for i in range(0, n, frame_len):
        chunk = samples[i : i + frame_len]
        frame_rms.append(math.sqrt(sum(v * v for v in chunk) / max(1, len(chunk))))
    max_fr = max(frame_rms, default=0.0)
    burst_thresh = max(sil_thresh, max_fr * 0.25)
    bursts = 0
    in_burst = False
    active_frames = 0
    for fr in frame_rms:
        if fr >= burst_thresh:
            active_frames += 1
            if not in_burst:
                bursts += 1
                in_burst = True
        else:
            in_burst = False
    duty_cycle = active_frames / max(1, len(frame_rms))

    # Spectral analysis
    freqs, power = compute_spectrum(samples, sample_rate)
    total_pow = sum(power[1:]) or 1e-18
    dom_idx = max(range(1, len(power)), key=lambda k: power[k])
    dom_hz = freqs[dom_idx]
    centroid_hz = sum(freqs[k] * power[k] for k in range(1, len(power))) / total_pow

    def band_pct(f_lo, f_hi):
        p = sum(power[k] for k in range(1, len(power)) if f_lo <= freqs[k] < f_hi)
        return round(100.0 * p / total_pow, 1)

    return {
        "duration_s": round(dur_s, 3),
        "peak_linear": round(peak, 4),
        "peak_dbfs": round(to_dbfs(peak), 2),
        "rms_overall_dbfs": round(to_dbfs(rms_all), 2),
        "rms_active_dbfs": round(to_dbfs(rms_active), 2),
        "crest_factor_db": round(crest_db, 2),
        "clipping_samples": clip_count,
        "leading_silence_ms": round(lead_sil_ms, 1),
        "trailing_silence_ms": round(trail_sil_ms, 1),
        "burst_count": bursts,
        "duty_cycle_pct": round(duty_cycle * 100.0, 1),
        "dominant_hz": round(dom_hz, 1),
        "spectral_centroid_hz": round(centroid_hz, 1),
        "bands_pct": {
            "under_300": band_pct(0, 300),
            "300_1000": band_pct(300, 1000),
            "1000_2500": band_pct(1000, 2500),
            "2500_5000": band_pct(2500, 5000),
            "over_5000": band_pct(5000, sample_rate / 2 + 1),
        },
        "norm_gain": round(compute_buffer_norm_gain(samples), 3),
    }


def compute_distance_cues(dist_m, play_radius_m=3.0, is_indoor=True):
    """Exact port of engine/spatial-audio.js computeDistanceCues."""
    safe_dist = max(0.0, float(dist_m))
    target_span = max(12.0, float(play_radius_m))
    ref_dist = 0.85 if is_indoor else min(3.5, max(1.8, target_span * 0.08))
    d = max(ref_dist, safe_dist)
    atten = (
        min(1.0, max(0.055, ref_dist / d))
        if is_indoor
        else min(1.0, max(0.032, (ref_dist / d) ** 1.18))
    )
    air_m = max(0.0, safe_dist - ref_dist)
    air_decay = 4.5 if is_indoor else max(12.0, target_span * 0.55)
    wet_decay = 5.5 if is_indoor else max(16.0, target_span * 0.75)
    air_hz = 1800.0 + (18000.0 - 1800.0) * math.exp(-air_m / air_decay)
    wet_ratio = (
        min(0.32, 0.02 + 0.30 * (1.0 - math.exp(-air_m / wet_decay)))
        if is_indoor
        else min(0.75, 0.03 + 0.72 * (1.0 - math.exp(-air_m / wet_decay)))
    )
    return {"atten": atten, "air_hz": air_hz, "wet_ratio": wet_ratio}


def apply_web_audio_lowpass_biquad(samples, cutoff_hz, sample_rate=44100, q=1.0):
    """Exact W3C Web Audio BiquadFilterNode lowpass (default Q=1.0) implementation."""
    nyq = sample_rate * 0.5
    fc = max(10.0, min(nyq * 0.99, float(cutoff_hz)))
    w0 = 2.0 * math.pi * fc / sample_rate
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    # Web Audio spec: lowpass uses Q in dB? Wait: in W3C Web Audio spec,
    # BiquadFilterNode lowpass computes alpha = sin(w0) / (2 * 10^(Q/20)) when Q is in dB!
    # For default Q = 1.0 dB, 10^(1/20) = 1.122018 -> very gentle +1 dB resonance near fc.
    q_lin = 10.0 ** (q / 20.0)
    alpha = sin_w0 / (2.0 * q_lin)
    b0 = (1.0 - cos_w0) * 0.5
    b1 = 1.0 - cos_w0
    b2 = (1.0 - cos_w0) * 0.5
    a0 = 1.0 + alpha
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha
    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0

    out = [0.0] * len(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(samples):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def apply_fractional_delay(samples, delay_sec, sample_rate=44100):
    if delay_sec <= 0.0:
        return list(samples)
    d = delay_sec * sample_rate
    di = int(math.floor(d))
    frac = d - di
    n = len(samples)
    out = [0.0] * n
    for i in range(n):
        idx0 = i - di
        idx1 = idx0 - 1
        s0 = samples[idx0] if 0 <= idx0 < n else 0.0
        s1 = samples[idx1] if 0 <= idx1 < n else 0.0
        out[i] = s0 * (1.0 - frac) + s1 * frac
    return out


def render_head_shadow_stereo(
    samples,
    dist_m,
    rel_deg,
    play_radius_m=3.0,
    use_head_shadow=True,
    is_indoor=True,
    sample_rate=44100,
    apply_norm_gain=True,
):
    """Exact offline DSP port of engine/spatial-audio.js HeadShadowPanner."""
    norm_g = compute_buffer_norm_gain(samples) if apply_norm_gain else 1.0
    cues = compute_distance_cues(dist_m, play_radius_m, is_indoor)
    rel_rad = math.radians(rel_deg)
    sin_a = math.sin(rel_rad)
    cos_a = math.cos(rel_rad)
    back_factor = max(0.0, -cos_a)

    scaled = [v * norm_g * cues["atten"] for v in samples]

    if not use_head_shadow:
        pinna_hz = max(1400.0, cues["air_hz"] * ((4200.0 / 18000.0) ** back_factor))
        filtered = apply_web_audio_lowpass_biquad(scaled, pinna_hz, sample_rate)
        gl = max(0.12, 0.5 - 0.5 * sin_a)
        gr = max(0.12, 0.5 + 0.5 * sin_a)
        left = [v * gl for v in filtered]
        right = [v * gr for v in filtered]
        return left, right, {
            "atten": cues["atten"],
            "air_hz": cues["air_hz"],
            "pinna_hz": pinna_hz,
            "left_gain": gl,
            "right_gain": gr,
            "left_shadow_hz": 18000.0,
            "right_shadow_hz": 18000.0,
            "itd_ms": 0.0,
        }

    pinna_hz = max(1100.0, cues["air_hz"] * ((3200.0 / 18000.0) ** back_factor))
    filtered = apply_web_audio_lowpass_biquad(scaled, pinna_hz, sample_rate)

    abs_sin = abs(sin_a)
    itd_sec = 0.00068 * abs_sin
    shadow_hz = 18000.0 * ((800.0 / 18000.0) ** abs_sin)
    near_g = 1.0 + 0.1 * abs_sin
    far_g = 0.16 ** abs_sin

    left_delay = itd_sec if sin_a > 0 else 0.0
    right_delay = itd_sec if sin_a < 0 else 0.0
    left_shadow_hz = shadow_hz if sin_a > 0 else 18000.0
    right_shadow_hz = shadow_hz if sin_a < 0 else 18000.0
    left_g = far_g if sin_a > 0 else near_g
    right_g = near_g if sin_a > 0 else far_g

    left = apply_fractional_delay(filtered, left_delay, sample_rate)
    if left_shadow_hz < 17999.0:
        left = apply_web_audio_lowpass_biquad(left, left_shadow_hz, sample_rate)
    left = [v * left_g for v in left]

    right = apply_fractional_delay(filtered, right_delay, sample_rate)
    if right_shadow_hz < 17999.0:
        right = apply_web_audio_lowpass_biquad(right, right_shadow_hz, sample_rate)
    right = [v * right_g for v in right]

    return left, right, {
        "atten": cues["atten"],
        "air_hz": cues["air_hz"],
        "pinna_hz": pinna_hz,
        "left_gain": left_g,
        "right_gain": right_g,
        "left_shadow_hz": left_shadow_hz,
        "right_shadow_hz": right_shadow_hz,
        "itd_ms": round(itd_sec * 1000.0, 3),
    }


def write_stereo_wav(path, left, right, sample_rate=44100):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    n = min(len(left), len(right))
    pcm = bytearray(n * 4)
    for i in range(n):
        lv = max(-1.0, min(1.0, left[i]))
        rv = max(-1.0, min(1.0, right[i]))
        struct.pack_into("<hh", pcm, i * 4, int(round(lv * 32767.0)), int(round(rv * 32767.0)))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(pcm))


def rms_stereo(left, right):
    n = max(1, min(len(left), len(right)))
    sq = sum(left[i] * left[i] + right[i] * right[i] for i in range(n))
    return math.sqrt(sq / (2.0 * n))


def run_analysis(generate_samples=False, samples_dir=DEFAULT_SAMPLES_DIR):
    clips = load_sfx_pack_bytes()
    report = {"creatures": {}, "rear_filter_impact": {}, "samples_generated": []}
    decoded_map = {}

    for cid in CREATURE_ORDER:
        raw = clips[cid]
        meta = probe_clip_metadata(raw)
        samples = decode_to_mono_float32(raw, sample_rate=44100)
        decoded_map[cid] = samples
        sig = analyze_creature_signal(samples, sample_rate=44100)
        report["creatures"][cid] = {
            "bytes": len(raw),
            **meta,
            **sig,
        }

        # Evaluate rear-facing low-pass filter impact at 1m, 2m, 3m, 5m (indoor)
        rear_rows = {}
        for dist_m in [1.0, 2.0, 3.0, 5.0]:
            l_a, r_a, info_a = render_head_shadow_stereo(samples, dist_m, 0.0, 3.0, True, True)
            l_b, r_b, info_b = render_head_shadow_stereo(samples, dist_m, 180.0, 3.0, True, True)
            rms_a = rms_stereo(l_a, r_a)
            rms_b = rms_stereo(l_b, r_b)
            rear_loss_db = to_dbfs(rms_b) - to_dbfs(rms_a)
            rear_rows[f"{int(dist_m)}m"] = {
                "ahead_pinna_hz": round(info_a["pinna_hz"], 1),
                "behind_pinna_hz": round(info_b["pinna_hz"], 1),
                "ahead_rms_dbfs": round(to_dbfs(rms_a), 2),
                "behind_rms_dbfs": round(to_dbfs(rms_b), 2),
                "rear_filter_loss_db": round(rear_loss_db, 2),
            }
        report["rear_filter_impact"][cid] = rear_rows

    if generate_samples:
        os.makedirs(samples_dir, exist_ok=True)
        pip = decoded_map["cricket"]
        gap_short = [0.0] * int(44100 * 0.45)

        # 1. Pip at 2m from all 8 directions (no per-sample renormalization!)
        for label, deg in EIGHT_DIRECTIONS:
            l, r, _ = render_head_shadow_stereo(pip, 2.0, float(deg), 3.0, True, True)
            out_path = os.path.join(samples_dir, f"pip_2m_{label}.wav")
            write_stereo_wav(out_path, l, r)
            report["samples_generated"].append(os.path.basename(out_path))

        # 2. Pip approaching from 5m -> 3m -> 2m -> 1m (straight ahead)
        app_l, app_r = [], []
        for dist_m in [5.0, 3.0, 2.0, 1.0]:
            l, r, _ = render_head_shadow_stereo(pip, dist_m, 0.0, 3.0, True, True)
            app_l.extend(l)
            app_r.extend(r)
            app_l.extend(gap_short)
            app_r.extend(gap_short)
        app_path = os.path.join(samples_dir, "pip_approach_5m_to_1m.wav")
        write_stereo_wav(app_path, app_l, app_r)
        report["samples_generated"].append(os.path.basename(app_path))

        # 3. Pip directly ahead compared with directly behind at 2m
        la, ra, _ = render_head_shadow_stereo(pip, 2.0, 0.0, 3.0, True, True)
        lb, rb, _ = render_head_shadow_stereo(pip, 2.0, 180.0, 3.0, True, True)
        cmp_path = os.path.join(samples_dir, "pip_compare_ahead_vs_behind_2m.wav")
        write_stereo_wav(cmp_path, la + gap_short + lb, ra + gap_short + rb)
        report["samples_generated"].append(os.path.basename(cmp_path))

        # 4. All 7 creatures at consistent 2m, Front Right (+45 deg)
        for cid in CREATURE_ORDER:
            l, r, _ = render_head_shadow_stereo(decoded_map[cid], 2.0, 45.0, 3.0, True, True)
            out_path = os.path.join(samples_dir, f"creature_{cid}_2m_front_right.wav")
            write_stereo_wav(out_path, l, r)
            report["samples_generated"].append(os.path.basename(out_path))

        report_path = os.path.join(samples_dir, "analysis_report.json")
        with open(report_path, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)

    return report


def main():
    parser = argparse.ArgumentParser(description="Analyze SoundSeekers creature recordings and render spatial comparison samples.")
    parser.add_argument("--generate-samples", action="store_true", help="Generate stereo WAV comparison samples into dev-tools/spatial-samples/")
    parser.add_argument("--samples-dir", default=DEFAULT_SAMPLES_DIR, help="Output directory for comparison WAV samples")
    args = parser.parse_args()
    report = run_analysis(generate_samples=args.generate_samples, samples_dir=args.samples_dir)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
