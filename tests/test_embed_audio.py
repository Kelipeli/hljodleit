import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import embed_audio


class TestEmbedAudioSafety(unittest.TestCase):
    def setUp(self):
        self.base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

    def test_blocks_path_traversal_and_external_paths(self):
        with self.assertRaises(RuntimeError):
            embed_audio.inline_local_scripts('<script src="../secret.js"></script>', self.base_dir)
        with self.assertRaises(RuntimeError):
            embed_audio.inline_local_scripts('<script src="embed_audio.py"></script>', self.base_dir)

    def test_preserves_html_comments_and_inlines_valid_module(self):
        html = '<!-- <script src="ignored.js"></script> --><script src="game/diagnostics.js"></script>'
        out = embed_audio.inline_local_scripts(html, self.base_dir)
        self.assertIn('<!-- <script src="ignored.js"></script> -->', out)
        self.assertIn('__INLINED__: game/diagnostics.js', out)
        embed_audio.assert_no_external_scripts(out, 'test')

    def test_assert_no_external_scripts_catches_dangling_tag(self):
        with self.assertRaises(RuntimeError):
            embed_audio.assert_no_external_scripts('<script src="https://cdn.example/x.js"></script>', 'test')

    def test_sw_does_not_overwrite_index_on_subpage_navigation(self):
        sw_path = os.path.join(self.base_dir, 'sw.js')
        with open(sw_path, 'r', encoding='utf-8') as f:
            sw = f.read()
        self.assertIn("reqUrl.pathname.endsWith('/index.html')", sw)
        self.assertNotIn("e.request.mode === 'navigate' ? './index.html'", sw)

    def test_story_manifest_caching_and_single_clip_invalidation(self):
        scripts_dir = os.path.join(self.base_dir, 'scripts')
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        import build_storybook_audio as bsa
        import copy
        import json
        import tempfile

        # 1. Self-contained deterministic fixture in a temp directory (never relies on gitignored audio_cache)
        with tempfile.TemporaryDirectory() as tmpdir:
            mini_bank = {
                'characters': {'pip': {'voice': 'Puck', 'style': 'cheerful'}},
                'clips': [
                    {'id': 'c1', 'speaker': 'pip', 'is': 'Halló', 'en': 'Hello', 'da': 'Hej'},
                    {'id': 'c2', 'speaker': 'pip', 'is': 'Bless', 'en': 'Bye', 'da': 'Farvel'},
                ]
            }
            mini_bundle = {'sfx': {}, 'tts': {}}
            mini_manifest = {'version': 1, 'clips': {}}
            import base64, hashlib
            dummy_mp3_1 = b'ID3\x03\x00\x00\x00\x00\x00\x00' + (b'\x11' * 96)
            dummy_mp3_2 = b'ID3\x03\x00\x00\x00\x00\x00\x00' + (b'\x22' * 96)
            b64_1 = base64.b64encode(dummy_mp3_1).decode('ascii')
            b64_2 = base64.b64encode(dummy_mp3_2).decode('ascii')
            for lang in ('is', 'en', 'da'):
                for idx_c, c in enumerate(mini_bank['clips']):
                    k = f'{lang}|story|{c["id"]}'
                    raw_bytes = dummy_mp3_1 if idx_c == 0 else dummy_mp3_2
                    mini_bundle['tts'][k] = b64_1 if idx_c == 0 else b64_2
                    fp = bsa.compute_source_text_fingerprint(c['id'], c[lang], lang, 'Puck', 'cheerful')
                    mini_manifest['clips'][k] = {
                        'source_text_fp': fp,
                        'sha256': fp,
                        'mp3_sha256': hashlib.sha256(raw_bytes).hexdigest(),
                        'validation_status': 'verified',
                    }
            # Write fixture manifest to temp file to verify portable JSON round-trip
            tmp_manifest_path = os.path.join(tmpdir, 'story_manifest.json')
            with open(tmp_manifest_path, 'w', encoding='utf-8') as f:
                json.dump(mini_manifest, f)
            with open(tmp_manifest_path, 'r', encoding='utf-8') as f:
                loaded_manifest = json.load(f)

            _, stats0 = bsa.build_generation_plan(mini_bank, mini_bundle, loaded_manifest, ['is', 'en', 'da'])
            self.assertEqual(stats0['new_clips'], 0)
            self.assertEqual(stats0['changed_clips'], 0)
            self.assertEqual(stats0['api_requests'], 0, 'Completed validated fixture must require 0 API requests')

            # Edit 1 clip in English -> only that 1 clip is invalidated
            mutated = copy.deepcopy(mini_bank)
            mutated['clips'][0]['en'] = mutated['clips'][0]['en'] + ' (edited)'
            _, stats1 = bsa.build_generation_plan(mutated, mini_bundle, loaded_manifest, ['is', 'en', 'da'])
            self.assertEqual(stats1['changed_clips'], 1, 'Editing one line must invalidate only that 1 clip')
            self.assertEqual(stats1['api_requests'], 1)

            # Swapping two recordings without changing dialogue MUST be detected as mismatched
            swapped_bundle = copy.deepcopy(mini_bundle)
            swapped_bundle['tts']['en|story|c1'], swapped_bundle['tts']['en|story|c2'] = (
                swapped_bundle['tts']['en|story|c2'], swapped_bundle['tts']['en|story|c1']
            )
            _, stats_swap = bsa.build_generation_plan(mini_bank, swapped_bundle, loaded_manifest, ['is', 'en', 'da'])
            self.assertEqual(stats_swap['mismatched_clips'], 2, 'Swapped recordings must be detected via mp3_sha256')

            # Corrupt MP3 bytes MUST be detected
            corrupt_bundle = copy.deepcopy(mini_bundle)
            corrupt_bundle['tts']['en|story|c1'] = base64.b64encode(b'NOT_AN_MP3' * 12).decode('ascii')
            _, stats_corrupt = bsa.build_generation_plan(mini_bank, corrupt_bundle, loaded_manifest, ['is', 'en', 'da'])
            self.assertEqual(stats_corrupt['corrupt_clips'], 1, 'Corrupt MP3 must be detected')

            # Missing mp3_sha256 in manifest MUST NOT be classified as verified (closes Section 14 loophole)
            no_sha_manifest = copy.deepcopy(loaded_manifest)
            del no_sha_manifest['clips']['en|story|c1']['mp3_sha256']
            _, stats_no_sha = bsa.build_generation_plan(mini_bank, mini_bundle, no_sha_manifest, ['is', 'en', 'da'])
            self.assertEqual(stats_no_sha['uncertain_clips'], 1, 'Missing mp3_sha256 must be classified as uncertain, never verified')

            # Changing character voice invalidates only that speaker's clips (all 6 here)
            voice_mut = copy.deepcopy(mini_bank)
            voice_mut['characters']['pip']['voice'] = 'Fenrir'
            _, stats_voice = bsa.build_generation_plan(voice_mut, mini_bundle, loaded_manifest, ['is', 'en', 'da'])
            self.assertEqual(stats_voice['changed_clips'], 6)

            # Deterministic audio_sha regardless of key insertion order
            b_order_1 = {'sfx': {'a': '1', 'b': '2'}, 'tts': {'is|1': 'x', 'en|1': 'y'}}
            b_order_2 = {'tts': {'en|1': 'y', 'is|1': 'x'}, 'sfx': {'b': '2', 'a': '1'}}
            s1 = hashlib.sha256(json.dumps(b_order_1, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()[:10]
            s2 = hashlib.sha256(json.dumps(b_order_2, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()[:10]
            self.assertEqual(s1, s2, 'Canonical audio cache hash must be order-independent')

        # 2. Portable release manifest check (works on clean checkouts without audio_cache/)
        bank = bsa.load_story_bank()
        portable_manifest = bsa.load_manifest()
        self.assertGreaterEqual(len(portable_manifest.get('clips', {})), 171, 'Portable manifest must track all 171 clips')
        # Reconstruct bundle from published docs packs if audio_cache/audio_bundle.json is absent
        bundle = bsa.ensure_master_bundle()
        if not bundle.get('tts'):
            docs_dir = os.path.join(self.base_dir, 'docs')
            for pack in ('audio_is.json', 'audio_en.json', 'audio_da.json'):
                p = os.path.join(docs_dir, pack)
                if os.path.exists(p):
                    with open(p, 'r', encoding='utf-8') as f:
                        bundle['tts'].update(json.load(f).get('tts', {}))
        _, real_stats = bsa.build_generation_plan(bank, bundle, portable_manifest, ['is', 'en', 'da'])
        unresolved = sum(
            1 for m in portable_manifest.get('clips', {}).values()
            if m.get('validation_status') not in (
                'verified',
                'recovered_needs_review',
                'automatically_validated',
                'requires_listening_review',
                'manually_verified',
            )
        )
        self.assertEqual(real_stats['new_clips'], 0, 'No clips should be classified as missing on clean checkout')
        self.assertEqual(real_stats['changed_clips'], unresolved, 'Only unresolved clips should remain uncached')
        self.assertEqual(real_stats['api_requests'], unresolved)

    def test_story_recovery_alignment_missing_line_and_preservation(self):
        scripts_dir = os.path.join(self.base_dir, 'scripts')
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        import json
        import recover_story_audio as rsa

        # 1. Multiple dialogue lines with internal pauses align accurately without splitting internal pauses
        expected = [
            {'clip_id': 'c1', 'bundle_key': 'en|story|c1', 'expected_text': 'Hello there... I am Pip.', 'generation_order': 0},
            {'clip_id': 'c2', 'bundle_key': 'en|story|c2', 'expected_text': 'Inside a very large sock.', 'generation_order': 1},
        ]
        words = [
            {'word': 'Hello', 'start': 0.2, 'end': 0.5},
            {'word': 'there', 'start': 0.55, 'end': 0.8},
            # 0.7s internal dramatic pause inside c1
            {'word': 'I', 'start': 1.5, 'end': 1.6},
            {'word': 'am', 'start': 1.65, 'end': 1.8},
            {'word': 'Pip', 'start': 1.85, 'end': 2.1},
            # inter-clip pause
            {'word': 'Inside', 'start': 3.6, 'end': 3.9},
            {'word': 'a', 'start': 3.95, 'end': 4.05},
            {'word': 'very', 'start': 4.1, 'end': 4.35},
            {'word': 'large', 'start': 4.4, 'end': 4.7},
            {'word': 'sock', 'start': 4.75, 'end': 5.1},
        ]
        silences = [(0.8, 1.5, 0.7), (2.1, 3.6, 1.5)]
        aligned = rsa.align_clips_to_words(expected, words, silences, 5.5)
        rsa.refine_boundaries(aligned, silences, 5.5)
        self.assertTrue(aligned[0]['found'] and aligned[1]['found'])
        self.assertLessEqual(aligned[0]['start_s'], 0.2)
        self.assertGreaterEqual(aligned[0]['end_s'], 2.1)
        self.assertLess(aligned[0]['end_s'], aligned[1]['start_s'])
        st0, _ = rsa.classify_clip(aligned[0], 'en', aligned[0]['end_s'] - aligned[0]['start_s'], total_in_master=2)
        st1, _ = rsa.classify_clip(aligned[1], 'en', aligned[1]['end_s'] - aligned[1]['start_s'], total_in_master=2)
        self.assertEqual(st0, rsa.STATUS_VERIFIED)
        self.assertEqual(st1, rsa.STATUS_VERIFIED)

        # 2. Missing middle line is detected without shifting subsequent line
        expected_3 = [
            {'clip_id': 'a', 'bundle_key': 'en|story|a', 'expected_text': 'Good morning Granny.', 'generation_order': 0},
            {'clip_id': 'b', 'bundle_key': 'en|story|b', 'expected_text': 'This line was completely omitted.', 'generation_order': 1},
            {'clip_id': 'c', 'bundle_key': 'en|story|c', 'expected_text': 'Thank you for listening.', 'generation_order': 2},
        ]
        words_2 = [
            {'word': 'Good', 'start': 0.2, 'end': 0.4},
            {'word': 'morning', 'start': 0.45, 'end': 0.8},
            {'word': 'Granny', 'start': 0.85, 'end': 1.2},
            {'word': 'Thank', 'start': 2.5, 'end': 2.8},
            {'word': 'you', 'start': 2.85, 'end': 3.0},
            {'word': 'for', 'start': 3.05, 'end': 3.2},
            {'word': 'listening', 'start': 3.25, 'end': 3.8},
        ]
        aligned_3 = rsa.align_clips_to_words(expected_3, words_2, [(1.2, 2.5, 1.3)], 4.2)
        rsa.refine_boundaries(aligned_3, [(1.2, 2.5, 1.3)], 4.2)
        self.assertTrue(aligned_3[0]['found'])
        self.assertFalse(aligned_3[1]['found'], 'Missing middle clip must be detected')
        self.assertTrue(aligned_3[2]['found'], 'Subsequent clip must remain aligned after missing line')
        self.assertGreaterEqual(aligned_3[2]['raw_start_s'], 2.4)

        # 3. Rejection of incorrectly divided dialogue (20+ chars in <1s)
        bad_item = {
            'clip': {'clip_id': 'bad', 'expected_text': 'A long sentence that cannot fit in half a second.', 'generation_order': 0},
            'found': True, 'start_s': 0.0, 'end_s': 0.4, 'similarity': 0.1, 'gap_before_s': 0.5, 'gap_after_s': 0.5,
        }
        bad_st, _ = rsa.classify_clip(bad_item, 'en', 0.4, total_in_master=2)
        self.assertNotEqual(bad_st, rsa.STATUS_VERIFIED)

        # 4. Verify real backup inventory: all 7 SFX + 1344 unrelated TTS preserved byte-for-byte & all 171 repaired MP3s decode
        if os.path.exists(rsa.INVENTORY_PATH) and os.path.exists(rsa.BUNDLE_PATH):
            with open(rsa.INVENTORY_PATH, 'r', encoding='utf-8') as f:
                inv = json.load(f)
            with open(rsa.BUNDLE_PATH, 'r', encoding='utf-8') as f:
                bundle = json.load(f)
            self.assertEqual(len(inv['unrelated_hashes']['sfx']), 7)
            self.assertEqual(len(inv['unrelated_hashes']['tts']), 1344)
            for k, h in inv['unrelated_hashes']['sfx'].items():
                self.assertEqual(rsa.sha256_str(bundle['sfx'][k]), h)
            for k, h in inv['unrelated_hashes']['tts'].items():
                self.assertEqual(rsa.sha256_str(bundle['tts'][k]), h)
            mp3s = [f for f in os.listdir(rsa.REPAIRED_MP3_DIR) if f.endswith('.mp3')]
            self.assertEqual(len(mp3s), 171, 'All 171 repaired MP3s must exist')
            for fname in mp3s:
                with open(os.path.join(rsa.REPAIRED_MP3_DIR, fname), 'rb') as mf:
                    hdr = mf.read(4)
                self.assertTrue(hdr.startswith(b'ID3') or (hdr[0] == 0xFF and (hdr[1] & 0xE0) == 0xE0), f'Invalid MP3 header: {fname}')


if __name__ == '__main__':
    unittest.main()
