import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import embed_audio
from scripts import replace_audio_clip as rac
from scripts import validate_audio_catalog as vac


def _generate_real_audio_file(out_path, freq_hz=440, duration_s=0.35):
    """Generate a genuine, playable audio file using local ffmpeg."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg is required to generate real audio test fixtures")
    cmd = [
        ffmpeg_bin,
        "-y",
        "-v", "error",
        "-f", "lavfi",
        "-i", f"sine=frequency={freq_hz}:duration={duration_s}",
        out_path,
    ]
    subprocess.run(cmd, check=True, timeout=15)
    with open(out_path, "rb") as f:
        return f.read()


class TestAudioFoundationTools(unittest.TestCase):
    def setUp(self):
        self.docs_dir = os.path.join(REPO_ROOT, "docs")

    def test_validate_published_catalog_clean_pass_with_shared_riddles(self):
        report = vac.validate_catalog(self.docs_dir, repo_root=REPO_ROOT)
        self.assertEqual(len(report["errors"]), 0, f"Unexpected errors: {report['errors']}")
        self.assertEqual(report["summary"]["packCount"], 19)
        self.assertEqual(report["summary"]["totalAssets"], 1864)
        self.assertEqual(report["summary"]["ttsAssets"], 1857)
        self.assertEqual(report["summary"]["sfxAssets"], 7)
        self.assertEqual(report["decoderCheckExecuted"], False)
        for lang in ("is", "en", "da"):
            rs = report["summary"]["sharedRiddleSummary"][lang]
            self.assertEqual(rs["totalReferences"], 210)
            self.assertEqual(rs["distinctAudioKeys"], 189)
            self.assertEqual(rs["reusedReferences"], 21)

    def test_reconstruct_bundle_from_published_packs_without_private_cache(self):
        bundle = embed_audio.reconstruct_bundle_from_published_packs(self.docs_dir)
        self.assertEqual(len(bundle["sfx"]), 7)
        self.assertEqual(len(bundle["tts"]), 1857)
        self.assertIn("is|owl|fact", bundle["tts"])
        self.assertIn("en|story|ch2t_pip_01", bundle["tts"])

    def test_part1_cumulative_staging_same_pack_cross_pack_cross_lang_twice_restore_and_failure(self):
        orig_bundle = embed_audio.reconstruct_bundle_from_published_packs(self.docs_dir)
        with tempfile.TemporaryDirectory() as tmpdir:
            mp3_owl_1 = os.path.join(tmpdir, "owl_1.mp3")
            mp3_owl_2 = os.path.join(tmpdir, "owl_2.mp3")
            mp3_bee = os.path.join(tmpdir, "bee.mp3")
            mp3_story = os.path.join(tmpdir, "story.mp3")
            mp3_is_fox = os.path.join(tmpdir, "is_fox.mp3")

            b_owl_1 = _generate_real_audio_file(mp3_owl_1, freq_hz=440, duration_s=0.30)
            b_owl_2 = _generate_real_audio_file(mp3_owl_2, freq_hz=520, duration_s=0.32)
            b_bee = _generate_real_audio_file(mp3_bee, freq_hz=600, duration_s=0.30)
            b_story = _generate_real_audio_file(mp3_story, freq_hz=660, duration_s=0.28)
            b_is_fox = _generate_real_audio_file(mp3_is_fox, freq_hz=720, duration_s=0.30)

            stage_dir = os.path.join(tmpdir, "stage")

            # 1. Replace en|owl|fact
            r1 = rac.stage_replacement("en|owl|fact", mp3_owl_1, self.docs_dir, stage_dir, REPO_ROOT)
            self.assertEqual(r1["resumedStage"], False)
            self.assertEqual(r1["stagedReplacementCount"], 1)

            # 2. Replace en|bee|fact in the SAME package & SAME stage -> owl MUST stay replaced!
            r2 = rac.stage_replacement("en|bee|fact", mp3_bee, self.docs_dir, stage_dir, REPO_ROOT)
            self.assertEqual(r2["resumedStage"], True)
            self.assertEqual(r2["stagedReplacementCount"], 2)

            # 3. Replace en|story|ch2t_pip_01 in a DIFFERENT package (audio_en_story_ch2)
            r3 = rac.stage_replacement("en|story|ch2t_pip_01", mp3_story, self.docs_dir, stage_dir, REPO_ROOT)
            self.assertEqual(r3["affectedPackId"], "audio_en_story_ch2")
            self.assertEqual(r3["stagedReplacementCount"], 3)

            # 4. Replace is|fox|fact in a DIFFERENT language (audio_is_core)
            r4 = rac.stage_replacement("is|fox|fact", mp3_is_fox, self.docs_dir, stage_dir, REPO_ROOT)
            self.assertEqual(r4["affectedPackId"], "audio_is_core")
            self.assertEqual(r4["stagedReplacementCount"], 4)

            # 5. Replace en|owl|fact a SECOND time -> original backup must NOT be overwritten!
            r5 = rac.stage_replacement("en|owl|fact", mp3_owl_2, self.docs_dir, stage_dir, REPO_ROOT)
            self.assertEqual(r5["stagedReplacementCount"], 4)
            self.assertEqual(r5["historyLength"], 5)

            # 6. Attempt a FAILED replacement (header-only MP3) -> existing valid stage must remain intact!
            bad_mp3 = os.path.join(tmpdir, "bad_header_only.mp3")
            with open(bad_mp3, "wb") as bf:
                bf.write(b"ID3" + bytes(4093))
            with self.assertRaises(ValueError):
                rac.stage_replacement("da|owl|fact", bad_mp3, self.docs_dir, stage_dir, REPO_ROOT)

            # Verify all 4 replacements accumulated and ALL unrelated clips are byte-for-byte identical
            staged_packs = os.path.join(stage_dir, "packs")
            staged_report = vac.validate_catalog(staged_packs, repo_root=REPO_ROOT)
            self.assertEqual(staged_report["errors"], [], f"Staged validation errors: {staged_report['errors']}")
            self.assertEqual(staged_report["warnings"], [], f"Staged validation warnings: {staged_report['warnings']}")

            staged_bundle = embed_audio.reconstruct_bundle_from_published_packs(staged_packs)
            expected_overrides = {
                "en|owl|fact": b_owl_2,
                "en|bee|fact": b_bee,
                "en|story|ch2t_pip_01": b_story,
                "is|fox|fact": b_is_fox,
            }
            for k, orig_b64 in orig_bundle["tts"].items():
                if k in expected_overrides:
                    self.assertEqual(base64.b64decode(staged_bundle["tts"][k]), expected_overrides[k], f"Clip {k} mismatch")
                else:
                    self.assertEqual(staged_bundle["tts"][k], orig_b64, f"Unrelated clip {k} was altered")
            for k, orig_b64 in orig_bundle["sfx"].items():
                self.assertEqual(staged_bundle["sfx"][k], orig_b64, f"Unrelated SFX {k} was altered")

            # 7. Original backup for en|owl|fact still holds original published bytes -> restoring works cleanly!
            owl_backup = r1["backupOriginalPath"]
            with open(owl_backup, "rb") as obf:
                self.assertEqual(obf.read(), base64.b64decode(orig_bundle["tts"]["en|owl|fact"]))
            r_restore = rac.stage_replacement("en|owl|fact", owl_backup, self.docs_dir, stage_dir, REPO_ROOT)
            self.assertEqual(r_restore["historyLength"], 6)
            restored_bundle = embed_audio.reconstruct_bundle_from_published_packs(staged_packs)
            self.assertEqual(restored_bundle["tts"]["en|owl|fact"], orig_bundle["tts"]["en|owl|fact"])
            # Bee, story, and is|fox must STILL remain replaced after restoring owl!
            self.assertEqual(base64.b64decode(restored_bundle["tts"]["en|bee|fact"]), b_bee)
            self.assertEqual(base64.b64decode(restored_bundle["tts"]["en|story|ch2t_pip_01"]), b_story)
            self.assertEqual(base64.b64decode(restored_bundle["tts"]["is|fox|fact"]), b_is_fox)

            # 8. Incompatible baseAudioSha or incomplete staging directory is rejected
            bad_stage = os.path.join(tmpdir, "incomplete_stage")
            os.makedirs(bad_stage)
            with open(os.path.join(bad_stage, "stray.txt"), "w", encoding="utf-8") as sf:
                sf.write("incomplete")
            with self.assertRaises(ValueError):
                rac.stage_replacement("en|owl|fact", mp3_owl_1, self.docs_dir, bad_stage, REPO_ROOT)

            state_path = os.path.join(stage_dir, rac.STAGING_STATE_FILENAME)
            with open(state_path, "r", encoding="utf-8") as sf:
                st_obj = json.load(sf)
            st_obj["baseAudioSha"] = "deadbeef00"
            with open(state_path, "w", encoding="utf-8") as sf:
                json.dump(st_obj, sf)
            with self.assertRaises(ValueError):
                rac.stage_replacement("en|owl|fact", mp3_owl_1, self.docs_dir, stage_dir, REPO_ROOT)

    def test_part2_invalid_audio_rejected_and_real_audio_metadata_reported(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            # Exact Codex reproduction: header-only MP3 b'ID3' + bytes(4093)
            header_only_mp3 = os.path.join(tmpdir, "header_only.mp3")
            with open(header_only_mp3, "wb") as f:
                f.write(b"ID3" + bytes(4093))
            with self.assertRaises(ValueError):
                rac.validate_replacement_file(header_only_mp3)

            # Malformed WAV container (valid RIFF/WAVE header + garbage payload)
            bad_wav = os.path.join(tmpdir, "bad.wav")
            with open(bad_wav, "wb") as f:
                f.write(b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 128)
            with self.assertRaises(ValueError):
                rac.validate_replacement_file(bad_wav)

            # Malformed OGG container
            bad_ogg = os.path.join(tmpdir, "bad.ogg")
            with open(bad_ogg, "wb") as f:
                f.write(b"OggS" + b"\x00" * 256)
            with self.assertRaises(ValueError):
                rac.validate_replacement_file(bad_ogg)

            # HTML masquerading as audio
            bad_html = os.path.join(tmpdir, "bad.html")
            with open(bad_html, "w", encoding="utf-8") as f:
                f.write("<html><body>not audio</body></html>" * 10)
            with self.assertRaises(ValueError):
                rac.validate_replacement_file(bad_html)

            # Valid real MP3 reports codec, sample rate, channels, duration, and verified=True
            good_mp3 = os.path.join(tmpdir, "valid.mp3")
            _generate_real_audio_file(good_mp3, freq_hz=440, duration_s=0.4)
            meta = rac.validate_replacement_file(good_mp3)
            self.assertTrue(meta["verified"])
            self.assertEqual(meta["codec"], "mp3")
            self.assertGreater(meta["sampleRate"], 0)
            self.assertGreater(meta["channels"], 0)
            self.assertGreater(meta["durationSeconds"], 0.2)

            # When ffmpeg/ffprobe are unavailable: preview reports unverified, --apply is BLOCKED!
            with mock.patch("scripts.validate_audio_catalog.shutil.which", return_value=None):
                preview_meta = rac.validate_replacement_file(good_mp3, require_verified=False)
                self.assertFalse(preview_meta["verified"])
                self.assertEqual(preview_meta["verificationTool"], "unavailable")
                with self.assertRaises(ValueError):
                    rac.validate_replacement_file(good_mp3, require_verified=True)

            # Protected stage dirs (docs/ and audio_cache/) still rejected
            with self.assertRaises(ValueError):
                rac.stage_replacement("is|owl|fact", good_mp3, self.docs_dir, self.docs_dir, REPO_ROOT)
            with self.assertRaises(ValueError):
                rac.stage_replacement("is|owl|fact", good_mp3, self.docs_dir, os.path.join(REPO_ROOT, "audio_cache"), REPO_ROOT)

    def test_validator_detects_size_budget_exceeded_corrupted_pack_and_decode_mode(self):
        # 1. Size budget exceeded on real published packs
        budget_report = vac.validate_catalog(
            self.docs_dir,
            repo_root=REPO_ROOT,
            max_pack_mib=10.0,
            warn_pack_mib=5.0,
        )
        self.assertTrue(
            any("exceeds Cloudflare 10.0 MiB limit" in e for e in budget_report["errors"]),
            f"Expected size budget error, got: {budget_report['errors']}",
        )

        # 2. Thorough --decode mode catches header-only MP3 inside a pack!
        with tempfile.TemporaryDirectory() as tmpdir:
            mini_docs = os.path.join(tmpdir, "docs")
            os.makedirs(mini_docs)
            fake_raw = b"ID3" + bytes(4093)
            b64 = base64.b64encode(fake_raw).decode("ascii")
            bin_bytes, bin_sha, idx_bytes, idx_sha, _ = embed_audio.build_binary_pack_bytes(
                "audio_en_story_ch2", "tts", {"en|story|ch2t_pip_01": b64}, lang="en", chapter="ch2"
            )
            with open(os.path.join(mini_docs, "audio_en_story_ch2.pack.bin"), "wb") as f:
                f.write(bin_bytes)
            with open(os.path.join(mini_docs, "audio_en_story_ch2.pack.json"), "wb") as f:
                f.write(idx_bytes)
            manifest = {
                "format": "hljodleit-bin-manifest-v1",
                "version": "v-test",
                "audioSha": "0000000000",
                "packs": [{
                    "packId": "audio_en_story_ch2",
                    "kind": "tts",
                    "lang": "en",
                    "chapter": "ch2",
                    "binUrl": "./audio_en_story_ch2.pack.bin",
                    "indexUrl": "./audio_en_story_ch2.pack.json",
                    "sha256": bin_sha,
                    "indexSha256": idx_sha,
                    "byteLength": len(bin_bytes),
                    "clipCount": 1,
                    "complete": True,
                }],
                "clipPackMap": {"en|story|ch2t_pip_01": "audio_en_story_ch2"},
            }
            with open(os.path.join(mini_docs, "audio_packs_manifest.json"), "w", encoding="utf-8") as f:
                json.dump(manifest, f)

            dec_rep = vac.validate_catalog(mini_docs, repo_root=tmpdir, decode_audio=True)
            self.assertTrue(dec_rep["decoderCheckExecuted"])
            self.assertTrue(
                any("Decode check failed" in e for e in dec_rep["errors"]),
                f"Expected decode error on header-only MP3, got: {dec_rep['errors']}",
            )

            # 3. Corrupted binary SHA-256 detected
            with open(os.path.join(mini_docs, "audio_en_story_ch2.pack.bin"), "wb") as f:
                f.write(bin_bytes[:-1] + bytes([bin_bytes[-1] ^ 0xFF]))
            corrupt_rep = vac.validate_catalog(mini_docs, repo_root=tmpdir)
            self.assertTrue(
                any("Corrupted binary SHA-256" in e for e in corrupt_rep["errors"]),
                f"Expected SHA-256 corruption error, got: {corrupt_rep['errors']}",
            )

    def test_classify_story_chapter_handles_ch2t_and_future_chapters(self):
        self.assertEqual(embed_audio._classify_story_chapter("ch2t_pip_01", {}), "ch2")
        self.assertEqual(embed_audio._classify_story_chapter("ch6_nar_01", {}), "ch6")
        self.assertEqual(embed_audio._classify_story_chapter("ch12_end_01", {}), "ch12")
        self.assertEqual(embed_audio._classify_story_chapter("intro_nar_01", {}), "ch1")


if __name__ == "__main__":
    unittest.main()
