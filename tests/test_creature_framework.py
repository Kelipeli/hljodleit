import copy
import json
import os
import sys
import tempfile
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts import create_creature as cc
from scripts import validate_creatures as vc


class TestCreatureFrameworkTools(unittest.TestCase):
    def setUp(self):
        self.docs_dir = os.path.join(REPO_ROOT, "docs")
        self.freyja_path = os.path.join(REPO_ROOT, "creatures", "examples", "freyja.creature.json")
        self.audio_index = vc.load_published_audio_index(self.docs_dir)
        self.prod_creatures, self.sound_lessons = vc.load_production_catalog(REPO_ROOT)

    def test_production_catalog_passes_release_validation(self):
        rep = vc.validate_catalog_list(
            self.prod_creatures,
            mode="release",
            audio_index=self.audio_index,
            sound_lessons=self.sound_lessons,
            require_core_ids=True,
        )
        self.assertEqual(rep["errors"], [], f"Production catalog errors: {rep['errors']}")
        self.assertEqual(rep["creatureCount"], 7)

    def test_freyja_example_passes_draft_and_fails_release(self):
        with open(self.freyja_path, "r", encoding="utf-8") as f:
            freyja = json.load(f)
        existing_ids = {c["id"] for c in self.prod_creatures}

        d_errs, d_warns, _, d_stats = vc.validate_single_creature(
            freyja, mode="draft", audio_index=self.audio_index, existing_ids=existing_ids, check_existing_conflict=True
        )
        self.assertEqual(d_errs, [], f"Freyja draft should have 0 errors, got: {d_errs}")
        self.assertGreater(len(d_warns), 0, "Freyja draft must report missing audio & verification warnings")
        self.assertEqual(d_stats["riddleRefsByLang"], {"is": 5, "en": 5, "da": 5})
        self.assertEqual(d_stats["distinctRiddleKeysByLang"], {"is": 4, "en": 4, "da": 4})

        r_errs, _, _, _ = vc.validate_single_creature(
            freyja, mode="release", audio_index=self.audio_index, existing_ids=existing_ids, check_existing_conflict=True
        )
        self.assertGreater(len(r_errs), 0, "Freyja draft must NOT pass release validation")
        self.assertTrue(any("not release-ready" in e for e in r_errs))
        self.assertTrue(any("content verification" in e for e in r_errs))

    def test_invalid_creature_definitions_produce_clear_diagnostics(self):
        with open(self.freyja_path, "r", encoding="utf-8") as f:
            base = json.load(f)
        existing_ids = {c["id"] for c in self.prod_creatures}

        # 1. Duplicate / conflicting creature ID with existing production creature
        dup = copy.deepcopy(base)
        dup["id"] = "owl"
        errs, _, _, _ = vc.validate_single_creature(dup, mode="draft", audio_index=self.audio_index, existing_ids=existing_ids, check_existing_conflict=True)
        self.assertTrue(any("conflicts with an existing" in e for e in errs))

        # 2. Missing localized name
        no_da = copy.deepcopy(base)
        no_da["names"]["da"] = ""
        errs, _, _, _ = vc.validate_single_creature(no_da, mode="draft", audio_index=self.audio_index)
        self.assertTrue(any("Missing localized name for language 'da'" in e for e in errs))

        # 3. Missing language riddles
        no_lang = copy.deepcopy(base)
        del no_lang["riddles"]["en"]
        errs, _, _, _ = vc.validate_single_creature(no_lang, mode="draft", audio_index=self.audio_index)
        self.assertTrue(any("Missing riddles for language 'en'" in e for e in errs))

        # 4. Invalid riddle (bad correct index + empty question + conflicting shared key)
        bad_r = copy.deepcopy(base)
        bad_r["riddles"]["en"]["easy"][0]["correct"] = 9
        bad_r["riddles"]["en"]["hard"][0]["q"] = ""
        bad_r["riddles"]["en"]["medium"][1]["q"] = "Completely different spoken question under reused key r1!"
        errs, _, _, _ = vc.validate_single_creature(bad_r, mode="draft", audio_index=self.audio_index)
        self.assertTrue(any("invalid 'correct' answer index" in e for e in errs))
        self.assertTrue(any("empty or missing spoken question" in e for e in errs))
        self.assertTrue(any("conflicting spoken question text" in e for e in errs))

        # 5. Unreasonable call interval
        bad_int = copy.deepcopy(base)
        bad_int["intervalMs"] = 50
        errs, _, _, _ = vc.validate_single_creature(bad_int, mode="draft", audio_index=self.audio_index)
        self.assertTrue(any("Unreasonable call intervalMs" in e for e in errs))

        # 6. Missing required tutorial creature ('cricket') in catalog
        no_cricket = [c for c in self.prod_creatures if c["id"] != "cricket"]
        cat_rep = vc.validate_catalog_list(no_cricket, mode="release", audio_index=self.audio_index, sound_lessons=self.sound_lessons)
        self.assertTrue(any("Missing required tutorial creature ID: 'cricket'" in e for e in cat_rep["errors"]))
        self.assertTrue(any("references nonexistent creature 'cricket'" in e for e in cat_rep["errors"]))

        # 7. Duplicate ID inside catalog
        dup_cat = list(self.prod_creatures) + [copy.deepcopy(self.prod_creatures[0])]
        dup_rep = vc.validate_catalog_list(dup_cat, mode="release", audio_index=self.audio_index)
        self.assertTrue(any("Duplicate creature ID" in e for e in dup_rep["errors"]))

    def test_create_creature_utility_preview_apply_and_safety_guards(self):
        existing_ids = {c["id"] for c in self.prod_creatures}

        # Reject duplicate production ID
        with self.assertRaises(ValueError):
            cc.build_creature_draft("owl", "Ugla", "Owl", "Ugle", existing_ids=existing_ids)

        # Build valid draft & write to disposable directory
        draft = cc.build_creature_draft(
            "arctic_seal",
            "Selur",
            "Arctic Seal",
            "Arktisk sæl",
            collection="ocean_creatures",
            existing_ids=existing_ids,
        )
        errs, warns, _, _ = vc.validate_single_creature(
            draft, mode="draft", audio_index=self.audio_index, existing_ids=existing_ids, check_existing_conflict=True
        )
        self.assertEqual(errs, [])
        self.assertGreater(len(warns), 0)

        with tempfile.TemporaryDirectory() as tmpdir:
            out_path = os.path.join(tmpdir, "arctic_seal.creature.json")
            written = cc.create_creature_file(draft, out_path)
            self.assertTrue(os.path.isfile(written))
            # Refuses to overwrite existing file
            with self.assertRaises(ValueError):
                cc.create_creature_file(draft, out_path)


if __name__ == "__main__":
    unittest.main()
