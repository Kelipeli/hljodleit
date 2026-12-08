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


if __name__ == '__main__':
    unittest.main()
