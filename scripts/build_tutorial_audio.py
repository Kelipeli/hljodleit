"""
Tutorial Offline Voice Builder (Local Piper ONNX)
-------------------------------------------------
Extracts the exact 16 tutorial instruction strings per language (is, en, da)
directly from game/i18n.js, synthesizes iOS-compatible MPEG-1 Layer III MP3 clips
using local Piper ONNX models (is_ugla, en_amy, da_tale), and merges them into
audio_cache/audio_bundle.json under keys "{lang}|sys|tut_*".
"""

import argparse
import base64
import json
import os
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from build_system_audio import (
    BUNDLE_PATH,
    SYS_VOICE_MAP,
    VOICES_ONNX,
    _clip_cache_path,
    synth_clip,
)
from piper import PiperVoice

TUTORIAL_KEY_MAP = [
    ("tut_s1_indoor", "tutStep1Indoor"),
    ("tut_s1_outdoor", "tutStep1Outdoor"),
    ("tut_s1_phone", "tutStep1Phone"),
    ("tut_s2", "tutStep2"),
    ("tut_s2_outdoor", "tutStep2Outdoor"),
    ("tut_s3_indoor", "tutStep3Indoor"),
    ("tut_s3_outdoor", "tutStep3Outdoor"),
    ("tut_s3_phone", "tutStep3Phone"),
    ("tut_s4", "tutStep4"),
    ("tut_s4_outdoor", "tutStep4Outdoor"),
    ("tut_s4_noriddle", "tutStep4NoRiddle"),
    ("tut_s5_portal", "tutStep5Portal"),
    ("tut_s5_portal_home", "tutStep5PortalAtHome"),
    ("tut_done_indoor", "tutDoneIndoor"),
    ("tut_done_outdoor", "tutDoneOutdoor"),
    ("tut_done_phone", "tutDonePhone"),
]


def load_tutorial_texts():
    js = """
    const { I18N } = require('./game/i18n.js');
    const out = {};
    for (const lang of ['is', 'en', 'da']) {
      out[lang] = {};
      for (const [k, v] of Object.entries(I18N[lang])) {
        if (typeof v === 'string' && (k.startsWith('tutStep') || k.startsWith('tutDone'))) {
          out[lang][k] = v;
        }
      }
    }
    process.stdout.write(JSON.stringify(out));
    """
    res = subprocess.run(["node", "-e", js], capture_output=True, text=True, encoding="utf-8", check=True)
    return json.loads(res.stdout)


def main(force=False):
    texts = load_tutorial_texts()
    with open(BUNDLE_PATH, "r", encoding="utf-8") as f:
        bundle = json.load(f)

    orig_sfx = len(bundle["sfx"])
    orig_tts = len(bundle["tts"])
    orig_keys = set(bundle["tts"].keys())

    loaded_voices = {}
    def get_voice(vkey):
        if vkey not in loaded_voices:
            print(f"[Piper] Loading {vkey}...", flush=True)
            loaded_voices[vkey] = PiperVoice.load(VOICES_ONNX[vkey])
        return loaded_voices[vkey]

    added = 0
    for lang in ("is", "en", "da"):
        vkey, pitch = SYS_VOICE_MAP[lang]
        for clip_key, i18n_key in TUTORIAL_KEY_MAP:
            text = texts[lang].get(i18n_key)
            if not text:
                raise RuntimeError(f"Missing {lang}.{i18n_key} in game/i18n.js")
            # Strip decorative symbols/quotes that read awkwardly in TTS
            spoken = text.replace("—", ",").replace('"', "")
            clip_id = f"{lang}|sys|{clip_key}"
            if not force and clip_id in orig_keys:
                continue
            vobj = get_voice(vkey)
            out_mp3 = _clip_cache_path(f"{lang}_sys_{clip_key}", vkey, pitch, spoken)
            synth_clip(vobj, spoken, pitch, out_mp3)
            with open(out_mp3, "rb") as f:
                bundle["tts"][clip_id] = base64.b64encode(f.read()).decode("ascii")
            added += 1

    assert orig_keys.issubset(bundle["tts"].keys())
    tmp = BUNDLE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, BUNDLE_PATH)
    print(f"[DONE] Preserved {orig_sfx} SFX + {orig_tts} existing clips; synthesized {added} tutorial clips -> {len(bundle['tts'])} total TTS ({os.path.getsize(BUNDLE_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Synthesize 48 offline Piper tutorial clips (is/en/da).")
    ap.add_argument("--force", action="store_true", help="Re-synthesize even if already present.")
    args = ap.parse_args()
    main(force=args.force)
