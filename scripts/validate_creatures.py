#!/usr/bin/env python3
"""Creature catalog and draft definition validator for SoundSeekers / Hljodleit.

Supports validating:
- The full production creature catalog in game/content.js (--all)
- A single creature from the production catalog (--creature <id>)
- A standalone JSON creature definition file (--file <path>) in draft or release mode

Produces screen-reader-friendly plain-text output or --json, with exit code 0 on pass
and exit code 1 when confirmed errors are found.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import embed_audio  # noqa: E402


REQUIRED_LANGS = ("is", "en", "da")
VALID_TIERS = ("easy", "medium", "hard")
REQUIRED_SPEECH_KEYS = ("fact", "win", "win2", "wrong", "wrong2")
CORE_PERMANENT_IDS = ("cricket", "frog", "chime", "owl", "puffin", "fox", "bee")
REQUIRED_TUTORIAL_CREATURE_ID = "cricket"
CREATURE_ID_RE = re.compile(r"^[a-z][a-z0-9_]{1,23}$")
MIN_INTERVAL_MS = 800
MAX_INTERVAL_MS = 6000


def load_production_catalog(repo_root=REPO_ROOT):
    """Load CREATURES, CREATURE_FACTS, and SOUND_LESSONS from game/content.js via Node."""
    content_js = os.path.join(repo_root, "game", "content.js")
    if not os.path.isfile(content_js):
        raise FileNotFoundError(f"Missing game/content.js: {content_js}")
    if not shutil.which("node"):
        raise RuntimeError("Node.js is required to load game/content.js")
    probe = r"""
const content = require(process.argv[1]);
console.log(JSON.stringify({
  creatures: content.CREATURES || [],
  facts: content.CREATURE_FACTS || {},
  soundLessons: content.SOUND_LESSONS || []
}));
"""
    res = subprocess.run(
        ["node", "-e", probe, content_js],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=15,
    )
    data = json.loads(res.stdout)
    merged = []
    facts_map = data.get("facts") or {}
    for c in data.get("creatures") or []:
        item = dict(c)
        if not item.get("facts") and item.get("id") in facts_map:
            item["facts"] = facts_map[item["id"]]
        item.setdefault("status", "release")
        item.setdefault("collection", "core")
        item.setdefault("sfxId", item.get("id"))
        merged.append(item)
    return merged, data.get("soundLessons") or []


def load_published_audio_index(docs_dir):
    """Load indexed SFX and TTS clip ownership from published docs/*.pack.json."""
    manifest_path = os.path.join(docs_dir, embed_audio.AUDIO_PACKS_MANIFEST)
    if not os.path.isfile(manifest_path):
        return None
    with open(manifest_path, "r", encoding="utf-8") as mf:
        manifest = json.load(mf)
    sfx_owner = {}
    tts_owner = {}
    missing_packs = []
    for p in manifest.get("packs") or []:
        idx_path = os.path.join(docs_dir, p["indexUrl"])
        if not os.path.isfile(idx_path):
            missing_packs.append(p["packId"])
            continue
        with open(idx_path, "r", encoding="utf-8") as f_idx:
            idx_obj = json.load(f_idx)
        entries = idx_obj.get("entries") or {}
        if p.get("kind") == "sfx":
            for k in entries:
                sfx_owner[k] = p["packId"]
        else:
            for k in entries:
                tts_owner[k] = {"packId": p["packId"], "lang": p.get("lang"), "chapter": p.get("chapter")}
    return {
        "sfx": sfx_owner,
        "tts": tts_owner,
        "missingPacks": missing_packs,
    }


def compute_required_audio_checklist(creature):
    """Return the exact list of required SFX, speech, and riddle clip IDs for a creature."""
    cid = str(creature.get("id") or "")
    sfx_id = str(creature.get("sfxId") or cid)
    speech_keys = REQUIRED_SPEECH_KEYS
    audio_cfg = creature.get("audio")
    if isinstance(audio_cfg, dict) and isinstance(audio_cfg.get("speechKeys"), list) and audio_cfg["speechKeys"]:
        speech_keys = tuple(str(k) for k in audio_cfg["speechKeys"])

    checklist = {
        "sfx": [f"sfx|{sfx_id}"],
        "speech": [],
        "riddles": [],
    }
    for lang in REQUIRED_LANGS:
        for sk in speech_keys:
            checklist["speech"].append(f"{lang}|{cid}|{sk}")
        r_lang = (creature.get("riddles") or {}).get(lang) if isinstance(creature.get("riddles"), dict) else None
        seen_keys = []
        if isinstance(r_lang, dict):
            for tier in VALID_TIERS:
                for item in (r_lang.get(tier) or []):
                    if isinstance(item, dict) and item.get("key"):
                        rk = f"{lang}|{cid}|{item['key']}"
                        if rk not in seen_keys:
                            seen_keys.append(rk)
        checklist["riddles"].extend(seen_keys)
    return checklist


def validate_single_creature(
    creature,
    mode="release",
    audio_index=None,
    existing_ids=None,
    check_existing_conflict=False,
):
    """Validate one creature definition dict and return (errors, warnings, info, stats)."""
    errors = []
    warnings = []
    info = []
    stats = {
        "id": None,
        "status": None,
        "riddleRefsByLang": {},
        "distinctRiddleKeysByLang": {},
        "missingAudio": [],
    }

    if not isinstance(creature, dict):
        errors.append("Creature definition must be a JSON object.")
        return errors, warnings, info, stats

    cid = creature.get("id")
    stats["id"] = cid
    status = str(creature.get("status") or "release")
    stats["status"] = status

    # 1 & 2. Required permanent ID & stable formatting
    if not isinstance(cid, str) or not cid.strip():
        errors.append("Missing required permanent creature 'id'.")
        cid_label = "<missing-id>"
    else:
        cid_label = cid
        if cid == "replace_with_permanent_id":
            errors.append(f"[{cid_label}] Placeholder template ID must be replaced with a permanent creature ID.")
        elif not CREATURE_ID_RE.match(cid):
            errors.append(
                f"[{cid_label}] Invalid creature ID format (must match ^[a-z][a-z0-9_]{{1,23}}$)."
            )
        if check_existing_conflict and existing_ids and cid in existing_ids:
            errors.append(f"[{cid_label}] Creature ID conflicts with an existing production creature.")

    # Draft vs release status check
    if status not in ("draft", "release"):
        errors.append(f"[{cid_label}] Invalid status {status!r}; expected 'draft' or 'release'.")
    if mode == "release" and status != "release":
        errors.append(f"[{cid_label}] Creature is marked status='{status}' and is not release-ready.")

    # Call interval check
    interval_ms = creature.get("intervalMs")
    if not isinstance(interval_ms, (int, float)) or isinstance(interval_ms, bool):
        errors.append(f"[{cid_label}] Missing or non-numeric 'intervalMs'.")
    elif interval_ms < MIN_INTERVAL_MS or interval_ms > MAX_INTERVAL_MS:
        errors.append(
            f"[{cid_label}] Unreasonable call intervalMs={interval_ms} (expected {MIN_INTERVAL_MS}..{MAX_INTERVAL_MS} ms)."
        )

    # Localized names (is, en, da)
    names = creature.get("names")
    if not isinstance(names, dict):
        errors.append(f"[{cid_label}] Missing or invalid 'names' object.")
    else:
        for lang in REQUIRED_LANGS:
            val = names.get(lang)
            if not isinstance(val, str) or not val.strip():
                errors.append(f"[{cid_label}] Missing localized name for language '{lang}'.")

    # Educational facts (is, en, da)
    facts = creature.get("facts")
    if not isinstance(facts, dict):
        errors.append(f"[{cid_label}] Missing or invalid 'facts' object.")
    else:
        for lang in REQUIRED_LANGS:
            val = facts.get(lang)
            if not isinstance(val, str) or not val.strip():
                errors.append(f"[{cid_label}] Missing educational fact for language '{lang}'.")

    facts_meta = creature.get("factsMetadata")
    if isinstance(facts_meta, dict) and facts_meta.get("needsContentVerification"):
        msg = f"[{cid_label}] Educational facts are flagged as needing independent content verification."
        if mode == "release":
            errors.append(msg)
        else:
            warnings.append(msg)

    # Optional audio metadata check
    sfx_id = creature.get("sfxId") or cid
    if not isinstance(sfx_id, str) or not CREATURE_ID_RE.match(sfx_id):
        errors.append(f"[{cid_label}] Invalid 'sfxId' reference: {sfx_id!r}.")
    audio_cfg = creature.get("audio")
    if audio_cfg is not None:
        if not isinstance(audio_cfg, dict):
            errors.append(f"[{cid_label}] Invalid 'audio' metadata block (must be an object).")
        else:
            raw_sfx = audio_cfg.get("sfx")
            if raw_sfx is not None and (not isinstance(raw_sfx, str) or not raw_sfx.startswith("sfx|")):
                errors.append(f"[{cid_label}] Unsupported audio.sfx reference {raw_sfx!r} (expected 'sfx|<id>').")
            if mode == "release" and audio_cfg.get("audioStatus") == "placeholder":
                errors.append(f"[{cid_label}] Audio is marked 'placeholder' and is not release-ready.")
            elif mode == "draft" and audio_cfg.get("audioStatus") == "placeholder":
                warnings.append(f"[{cid_label}] Draft uses placeholder audio references (real recordings required before release).")

    # Riddles validation (structure, tiers, choices, correct index, shared key consistency, language parity)
    riddles = creature.get("riddles")
    riddle_keys_by_lang = {}
    if not isinstance(riddles, dict):
        errors.append(f"[{cid_label}] Missing or invalid 'riddles' object.")
    else:
        for lang in REQUIRED_LANGS:
            lang_block = riddles.get(lang)
            if not isinstance(lang_block, dict):
                errors.append(f"[{cid_label}] Missing riddles for language '{lang}'.")
                continue
            for extra_tier in lang_block.keys():
                if extra_tier not in VALID_TIERS:
                    errors.append(f"[{cid_label}] Invalid riddle difficulty tier {extra_tier!r} in language '{lang}'.")

            seen_q_by_key = {}
            total_refs = 0
            distinct_keys = set()
            for tier in VALID_TIERS:
                tier_list = lang_block.get(tier)
                if not isinstance(tier_list, list) or len(tier_list) == 0:
                    errors.append(f"[{cid_label}] Missing or empty riddle list for {lang}.{tier}.")
                    continue
                for idx_r, r_item in enumerate(tier_list):
                    total_refs += 1
                    loc = f"[{cid_label}] {lang}.{tier}[{idx_r}]"
                    if not isinstance(r_item, dict):
                        errors.append(f"{loc} must be an object.")
                        continue
                    rkey = r_item.get("key")
                    q_txt = r_item.get("q")
                    choices = r_item.get("choices")
                    correct = r_item.get("correct")

                    if not isinstance(rkey, str) or not re.match(r"^[a-z0-9_]+$", rkey):
                        errors.append(f"{loc} has invalid or missing riddle audio key {rkey!r}.")
                    else:
                        distinct_keys.add(rkey)
                    if not isinstance(q_txt, str) or not q_txt.strip():
                        errors.append(f"{loc} has empty or missing spoken question 'q'.")
                    if not isinstance(choices, list) or len(choices) < 2 or not all(isinstance(ch, str) and ch.strip() for ch in choices):
                        errors.append(f"{loc} must have at least 2 non-empty string 'choices'.")
                    if not isinstance(correct, int) or isinstance(correct, bool) or (isinstance(choices, list) and (correct < 0 or correct >= len(choices))):
                        errors.append(f"{loc} has invalid 'correct' answer index {correct!r}.")

                    # Allow intentionally shared riddle audio keys ONLY when spoken question text is equivalent
                    if isinstance(rkey, str) and isinstance(q_txt, str) and q_txt.strip():
                        norm_q = " ".join(q_txt.strip().split())
                        if rkey in seen_q_by_key and seen_q_by_key[rkey] != norm_q:
                            errors.append(
                                f"{loc} reuses riddle key {rkey!r} with conflicting spoken question text."
                            )
                        else:
                            seen_q_by_key[rkey] = norm_q

            stats["riddleRefsByLang"][lang] = total_refs
            stats["distinctRiddleKeysByLang"][lang] = len(distinct_keys)
            riddle_keys_by_lang[lang] = distinct_keys
            if total_refs > len(distinct_keys):
                info.append(
                    f"[{cid_label}] ({lang}) {total_refs} riddle references share {len(distinct_keys)} distinct audio keys."
                )

        # Inconsistent language riddle key coverage
        if len(riddle_keys_by_lang) == len(REQUIRED_LANGS):
            union_rkeys = set().union(*riddle_keys_by_lang.values())
            for lang in REQUIRED_LANGS:
                missing_rk = sorted(union_rkeys - riddle_keys_by_lang[lang])
                if missing_rk:
                    errors.append(
                        f"[{cid_label}] Language '{lang}' is missing riddle keys present in other languages: {', '.join(missing_rk)}"
                    )

    # Audio availability & package ownership checks
    if isinstance(cid, str) and CREATURE_ID_RE.match(cid):
        checklist = compute_required_audio_checklist(creature)
        if audio_index is None:
            msg = f"[{cid_label}] Published audio manifest not found; audio presence could not be verified."
            if mode == "release":
                errors.append(msg)
            else:
                warnings.append(msg)
        else:
            # SFX check
            if sfx_id not in audio_index["sfx"]:
                stats["missingAudio"].append(f"sfx|{sfx_id}")
                msg = f"[{cid_label}] Missing creature sound effect: sfx|{sfx_id}"
                (errors if mode == "release" else warnings).append(msg)
            elif audio_index["sfx"][sfx_id] != "audio_sfx":
                errors.append(f"[{cid_label}] Incorrect package ownership for sfx|{sfx_id}: {audio_index['sfx'][sfx_id]}")

            # Speech & riddle audio checks
            for clip_id in checklist["speech"] + checklist["riddles"]:
                if clip_id not in audio_index["tts"]:
                    stats["missingAudio"].append(clip_id)
                    msg = f"[{cid_label}] Missing recording: {clip_id}"
                    (errors if mode == "release" else warnings).append(msg)
                else:
                    owner = audio_index["tts"][clip_id]
                    expected_lang = clip_id.split("|", 1)[0]
                    if owner.get("lang") != expected_lang or owner.get("chapter") is not None:
                        errors.append(
                            f"[{cid_label}] Incorrect package ownership for {clip_id}: "
                            f"pack={owner.get('packId')} (lang={owner.get('lang')}, chapter={owner.get('chapter')})"
                        )

    return errors, warnings, info, stats


def validate_catalog_list(
    creatures,
    mode="release",
    audio_index=None,
    sound_lessons=None,
    require_core_ids=True,
):
    """Validate a full creature catalog list."""
    errors = []
    warnings = []
    info = []
    creature_stats = []

    if audio_index and audio_index.get("missingPacks"):
        errors.append(f"Published audio manifest references missing pack index files: {', '.join(audio_index['missingPacks'])}")

    seen_ids = set()
    for c in creatures:
        c_err, c_warn, c_info, c_st = validate_single_creature(c, mode=mode, audio_index=audio_index)
        cid = c.get("id") if isinstance(c, dict) else None
        if isinstance(cid, str) and cid:
            if cid in seen_ids:
                c_err.append(f"[{cid}] Duplicate creature ID in catalog.")
            seen_ids.add(cid)
        errors.extend(c_err)
        warnings.extend(c_warn)
        info.extend(c_info)
        creature_stats.append(c_st)

    if require_core_ids:
        for req_id in CORE_PERMANENT_IDS:
            if req_id not in seen_ids:
                errors.append(f"Missing core permanent creature ID: '{req_id}'.")
    if REQUIRED_TUTORIAL_CREATURE_ID not in seen_ids:
        errors.append(f"Missing required tutorial creature ID: '{REQUIRED_TUTORIAL_CREATURE_ID}'.")

    if sound_lessons:
        for lesson in sound_lessons:
            lcid = lesson.get("creatureId") if isinstance(lesson, dict) else None
            if lcid and lcid not in seen_ids:
                errors.append(f"SOUND_LESSONS item {lesson.get('id')!r} references nonexistent creature '{lcid}'.")

    return {
        "mode": mode,
        "creatureCount": len(creatures),
        "creatures": creature_stats,
        "errors": errors,
        "warnings": warnings,
        "info": info,
    }


def format_plain_text(report):
    lines = [
        f"SoundSeekers Creature Validation Report (mode: {report['mode']})",
        f"- Creatures validated: {report['creatureCount']}",
        f"- Confirmed errors: {len(report['errors'])}",
        f"- Warnings: {len(report['warnings'])}",
        "",
    ]
    for st in report["creatures"]:
        lines.append(
            f"- {st['id']} (status={st['status']}, missingAudio={len(st['missingAudio'])})"
        )
    if report["errors"]:
        lines.append("")
        lines.append("Confirmed Errors")
        for err in report["errors"]:
            lines.append(f"- ERROR: {err}")
    if report["warnings"]:
        lines.append("")
        lines.append("Warnings")
        for w in report["warnings"]:
            lines.append(f"- WARNING: {w}")
    if report["info"]:
        lines.append("")
        lines.append("Informational Notes")
        for n in report["info"]:
            lines.append(f"- INFO: {n}")
    lines.append("")
    lines.append(f"Validation Result: {'PASS' if not report['errors'] else 'FAIL'}")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Validate SoundSeekers creature catalog or standalone creature JSON files.")
    scope = parser.add_mutually_exclusive_group()
    scope.add_argument("--all", action="store_true", help="Validate the full production creature catalog (default)")
    scope.add_argument("--creature", default="", help="Validate one creature by permanent ID from the production catalog")
    scope.add_argument("--file", default="", help="Validate one standalone creature JSON file")
    parser.add_argument("--mode", choices=("auto", "draft", "release"), default="auto", help="Validation strictness (default: auto based on status)")
    parser.add_argument("--docs-dir", default=os.path.join(REPO_ROOT, "docs"), help="Published audio packs directory (default: docs/)")
    parser.add_argument("--repo-root", default=REPO_ROOT, help="Repository root")
    parser.add_argument("--json", action="store_true", dest="json_stdout", help="Output machine-readable JSON")
    args = parser.parse_args(argv)

    try:
        audio_index = load_published_audio_index(args.docs_dir)
        if args.file:
            if not os.path.isfile(args.file):
                raise FileNotFoundError(f"Creature file not found: {args.file}")
            with open(args.file, "r", encoding="utf-8") as cf:
                c_obj = json.load(cf)
            prod_creatures, _ = load_production_catalog(args.repo_root)
            existing_ids = {c["id"] for c in prod_creatures if c.get("id")}
            eff_mode = (c_obj.get("status") or "draft") if args.mode == "auto" else args.mode
            if eff_mode not in ("draft", "release"):
                eff_mode = "release"
            errs, warns, infos, st = validate_single_creature(
                c_obj,
                mode=eff_mode,
                audio_index=audio_index,
                existing_ids=existing_ids,
                check_existing_conflict=True,
            )
            report = {
                "mode": eff_mode,
                "creatureCount": 1,
                "creatures": [st],
                "errors": errs,
                "warnings": warns,
                "info": infos,
            }
        else:
            prod_creatures, sound_lessons = load_production_catalog(args.repo_root)
            eff_mode = "release" if args.mode == "auto" else args.mode
            if args.creature:
                found = [c for c in prod_creatures if c.get("id") == args.creature]
                if not found:
                    raise ValueError(f"Creature ID {args.creature!r} not found in production catalog.")
                errs, warns, infos, st = validate_single_creature(found[0], mode=eff_mode, audio_index=audio_index)
                report = {
                    "mode": eff_mode,
                    "creatureCount": 1,
                    "creatures": [st],
                    "errors": errs,
                    "warnings": warns,
                    "info": infos,
                }
            else:
                report = validate_catalog_list(
                    prod_creatures,
                    mode=eff_mode,
                    audio_index=audio_index,
                    sound_lessons=sound_lessons,
                    require_core_ids=True,
                )
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    if args.json_stdout:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        print(format_plain_text(report))
    return 1 if report["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
