import base64
import hashlib
import json
import os
import shutil
import sys
import tempfile
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import embed_audio
from scripts import replace_audio_clip as rac
from scripts import validate_audio_catalog as vac


def _make_valid_mp3_bytes(tag_byte, size=256):
    header = b"ID3\x03\x00\x00\x00\x00\x00\x00"
    return header + (bytes([tag_byte]) * (size - len(header)))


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

    def test_staged_replacement_preserves_unrelated_bytes_and_validates_cleanly(self):
        orig_bundle = embed_audio.reconstruct_bundle_from_published_packs(self.docs_dir)
        with tempfile.TemporaryDirectory() as tmpdir:
            new_mp3_path = os.path.join(tmpdir, "new_owl_fact.mp3")
            new_mp3 = _make_valid_mp3_bytes(0x7A, size=384)
            with open(new_mp3_path, "wb") as f:
                f.write(new_mp3)

            stage_dir = os.path.join(tmpdir, "stage")
            rep = rac.stage_replacement(
                clip_id="is|owl|fact",
                input_path=new_mp3_path,
                docs_dir=self.docs_dir,
                stage_dir=stage_dir,
                repo_root=REPO_ROOT,
            )
            self.assertEqual(rep["affectedPackId"], "audio_is_core")
            self.assertTrue(os.path.isfile(rep["backupOriginalPath"]))

            # Validate staged packs directory — must pass with 0 errors and 0 warnings (includes clipPackMap!)
            staged_report = vac.validate_catalog(rep["stagedPacksDir"], repo_root=REPO_ROOT)
            self.assertEqual(staged_report["errors"], [], f"Staged validation errors: {staged_report['errors']}")
            self.assertEqual(staged_report["warnings"], [], f"Staged validation warnings: {staged_report['warnings']}")

            # Verify ONLY is|owl|fact changed; every single other clip across all 19 packs is byte-for-byte identical!
            staged_bundle = embed_audio.reconstruct_bundle_from_published_packs(rep["stagedPacksDir"])
            self.assertEqual(len(staged_bundle["sfx"]), len(orig_bundle["sfx"]))
            self.assertEqual(len(staged_bundle["tts"]), len(orig_bundle["tts"]))
            for k, v in orig_bundle["sfx"].items():
                self.assertEqual(staged_bundle["sfx"][k], v, f"Unrelated SFX {k} was altered")
            for k, v in orig_bundle["tts"].items():
                if k == "is|owl|fact":
                    self.assertEqual(base64.b64decode(staged_bundle["tts"][k]), new_mp3)
                else:
                    self.assertEqual(staged_bundle["tts"][k], v, f"Unrelated TTS clip {k} was altered")

            # Verify backup matches original clip bytes for lossless restoration
            with open(rep["backupOriginalPath"], "rb") as bf:
                self.assertEqual(bf.read(), base64.b64decode(orig_bundle["tts"]["is|owl|fact"]))

    def test_rejects_invalid_replacements_and_protected_stage_dirs(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            bad_html = os.path.join(tmpdir, "bad.html")
            with open(bad_html, "w", encoding="utf-8") as f:
                f.write("<html><body>not audio</body></html>" * 10)
            with self.assertRaises(ValueError):
                rac.validate_replacement_file(bad_html)

            tiny = os.path.join(tmpdir, "tiny.mp3")
            with open(tiny, "wb") as f:
                f.write(b"ID3\x03")
            with self.assertRaises(ValueError):
                rac.validate_replacement_file(tiny)

            valid = os.path.join(tmpdir, "ok.mp3")
            with open(valid, "wb") as f:
                f.write(_make_valid_mp3_bytes(0x21, 128))

            # Unknown clip ID rejected
            with self.assertRaises(ValueError):
                rac.stage_replacement("is|owl|nonexistent", valid, self.docs_dir, os.path.join(tmpdir, "s1"), REPO_ROOT)

            # Staging directly inside docs/ or audio_cache/ rejected
            with self.assertRaises(ValueError):
                rac.stage_replacement("is|owl|fact", valid, self.docs_dir, self.docs_dir, REPO_ROOT)
            with self.assertRaises(ValueError):
                rac.stage_replacement(
                    "is|owl|fact",
                    valid,
                    self.docs_dir,
                    os.path.join(REPO_ROOT, "audio_cache"),
                    REPO_ROOT,
                )

    def test_validator_detects_size_budget_exceeded_and_corrupted_pack(self):
        # 1. Size budget exceeded on real published packs (audio_is_core is ~12.52 MiB)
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

        # 2. Corrupted binary pack hash detected in disposable copy
        with tempfile.TemporaryDirectory() as tmpdir:
            mini_docs = os.path.join(tmpdir, "docs")
            os.makedirs(mini_docs)
            raw = _make_valid_mp3_bytes(0x33, 128)
            b64 = base64.b64encode(raw).decode("ascii")
            bin_bytes, bin_sha, idx_bytes, idx_sha, _ = embed_audio.build_binary_pack_bytes(
                "audio_en_story_ch2", "tts", {"en|story|ch2t_pip_01": b64}, lang="en", chapter="ch2"
            )
            with open(os.path.join(mini_docs, "audio_en_story_ch2.pack.bin"), "wb") as f:
                # Flip last byte to corrupt binary
                f.write(bin_bytes[:-1] + bytes([bin_bytes[-1] ^ 0xFF]))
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
