#!/usr/bin/env python3
"""Read-only audio catalog validator for SoundSeekers / Hljodleit.

Works on a clean repository checkout using published binary audio packs in docs/
without requiring a private audio_cache/ directory or external Python packages.
"""

import argparse
import hashlib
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


DEFAULT_MAX_PACK_MIB = 25.0
DEFAULT_WARN_PACK_MIB = 20.0
BYTES_PER_MIB = 1024 * 1024


def detect_audio_format(raw_bytes):
    """Inspect leading bytes to identify audio container/frame header structurally."""
    if not raw_bytes or len(raw_bytes) < 4:
        return "empty_or_truncated"
    if raw_bytes[:3] == b"ID3":
        return "mp3_id3"
    if raw_bytes[0] == 0xFF and (raw_bytes[1] & 0xE0) == 0xE0:
        return "mp3_frame"
    if raw_bytes[:4] == b"RIFF" and len(raw_bytes) >= 12 and raw_bytes[8:12] == b"WAVE":
        return "wav"
    if raw_bytes[:4] == b"OggS":
        return "ogg"
    if len(raw_bytes) >= 8 and raw_bytes[4:8] == b"ftyp":
        return "mp4_m4a"
    return "unknown"


def _load_game_content_references(repo_root):
    """Extract creature, riddle, movement, and storybook references from game/content.js via Node if available."""
    content_js = os.path.join(repo_root, "game", "content.js")
    if not os.path.isfile(content_js) or not shutil.which("node"):
        return None
    probe = r"""
const content = require(process.argv[1]);
const creatures = (content.CREATURES || []).map(c => c.id);
const riddleRefsByLang = {};
const riddleKeysByLang = {};
for (const c of (content.CREATURES || [])) {
  const rByLang = c.riddles || {};
  for (const lang of Object.keys(rByLang)) {
    riddleRefsByLang[lang] = riddleRefsByLang[lang] || 0;
    riddleKeysByLang[lang] = riddleKeysByLang[lang] || [];
    for (const tier of Object.keys(rByLang[lang] || {})) {
      for (const item of (rByLang[lang][tier] || [])) {
        riddleRefsByLang[lang]++;
        if (item && item.key) riddleKeysByLang[lang].push(c.id + '|' + item.key);
      }
    }
  }
}
const mvIds = (content.MOVEMENT_CHALLENGES || []).map(m => m && m.id).filter(Boolean);
const storybookIds = (content.STORYBOOK_CHAPTERS || []).map(ch => ch && ch.id).filter(Boolean);
console.log(JSON.stringify({ creatures, riddleRefsByLang, riddleKeysByLang, mvIds, storybookIds }));
"""
    try:
        res = subprocess.run(
            ["node", "-e", probe, content_js],
            capture_output=True,
            text=True,
            check=True,
            timeout=15,
        )
        return json.loads(res.stdout)
    except Exception:
        return None


def _load_story_bank(repo_root):
    path = os.path.join(repo_root, "scripts", "story_content_bank.json")
    if not os.path.isfile(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _load_movement_bank(repo_root):
    path = os.path.join(repo_root, "scripts", "movement_challenges_bank.json")
    if not os.path.isfile(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def validate_catalog(
    docs_dir,
    repo_root=REPO_ROOT,
    max_pack_mib=DEFAULT_MAX_PACK_MIB,
    warn_pack_mib=DEFAULT_WARN_PACK_MIB,
    top_n=10,
):
    """Validate published binary audio packs and content references in read-only mode."""
    errors = []
    warnings = []
    info = []

    manifest_path = os.path.join(docs_dir, embed_audio.AUDIO_PACKS_MANIFEST)
    report = {
        "docsDir": os.path.abspath(docs_dir),
        "manifestPath": os.path.abspath(manifest_path),
        "decoderCheckExecuted": False,
        "formatInspectionMethod": "structural_header_only",
        "sizeBudget": {
            "maxPackMiB": max_pack_mib,
            "warnPackMiB": warn_pack_mib,
        },
        "summary": {
            "totalAssets": 0,
            "sfxAssets": 0,
            "ttsAssets": 0,
            "packCount": 0,
            "totalPackBytes": 0,
            "assetsByLanguage": {},
            "assetsByCategory": {},
            "assetsByPack": {},
            "sharedRiddleSummary": {},
        },
        "packages": [],
        "largestRecordings": [],
        "missingReferences": {
            "story": [],
            "creatures": [],
            "riddles": [],
            "movement": [],
            "sfx": [],
        },
        "orphanedRecordings": [],
        "errors": errors,
        "warnings": warnings,
        "info": info,
    }

    info.append(
        "Audio format check used structural binary header inspection only (MP3 ID3/MPEG sync, WAV, OGG); "
        "full PCM audio decoding via an external decoder was not executed."
    )

    if not os.path.isfile(manifest_path):
        errors.append(f"Missing audio packs manifest: {manifest_path}")
        return report

    try:
        with open(manifest_path, "r", encoding="utf-8") as mf:
            manifest = json.load(mf)
    except Exception as exc:
        errors.append(f"Failed to parse manifest JSON ({manifest_path}): {exc}")
        return report

    if not isinstance(manifest, dict) or manifest.get("format") != "hljodleit-bin-manifest-v1":
        errors.append(f"Unsupported or invalid manifest format: {manifest.get('format')!r}")
        return report

    packs = manifest.get("packs")
    if not isinstance(packs, list) or not packs:
        errors.append("Manifest contains no packs.")
        return report

    clip_pack_map = manifest.get("clipPackMap")
    has_clip_pack_map = isinstance(clip_pack_map, dict) and len(clip_pack_map) > 0
    if not has_clip_pack_map:
        warnings.append(
            "Manifest does not include authoritative clipPackMap lookup (legacy v1 manifest; "
            "runtime will use compatibility inference until the next release build)."
        )

    story_bank = _load_story_bank(repo_root)
    story_scene_map = {}
    if story_bank:
        for c in story_bank.get("clips", []):
            if c.get("id"):
                story_scene_map[c["id"]] = c.get("scene", "")

    seen_sfx = {}
    seen_tts = {}
    all_recordings = []
    pack_id_to_meta = {}
    langs_seen = set()
    keys_by_lang = {}

    max_bytes = int(max_pack_mib * BYTES_PER_MIB)
    warn_bytes = int(warn_pack_mib * BYTES_PER_MIB)

    for item in packs:
        if not isinstance(item, dict):
            errors.append("Manifest contains a non-object pack entry.")
            continue
        pack_id = str(item.get("packId") or "")
        kind = item.get("kind")
        lang = item.get("lang")
        chapter = item.get("chapter")
        idx_rel = item.get("indexUrl")
        bin_rel = item.get("binUrl")

        if not pack_id or not idx_rel or not bin_rel:
            errors.append(f"Invalid manifest pack reference (missing packId/indexUrl/binUrl): {item}")
            continue
        if pack_id in pack_id_to_meta:
            errors.append(f"Duplicate packId in manifest: {pack_id}")
        pack_id_to_meta[pack_id] = item

        idx_path = os.path.join(docs_dir, idx_rel)
        bin_path = os.path.join(docs_dir, bin_rel)

        pkg_info = {
            "packId": pack_id,
            "kind": kind,
            "lang": lang,
            "chapter": chapter,
            "byteLength": 0,
            "sizeMiB": 0.0,
            "clipCount": 0,
        }
        report["packages"].append(pkg_info)

        if not os.path.isfile(idx_path):
            errors.append(f"Missing pack index file for {pack_id}: {idx_rel}")
            continue
        if not os.path.isfile(bin_path):
            errors.append(f"Missing pack binary file for {pack_id}: {bin_rel}")
            continue

        with open(idx_path, "rb") as f_idx:
            idx_bytes = f_idx.read()
        with open(bin_path, "rb") as f_bin:
            bin_bytes = f_bin.read()

        pkg_info["byteLength"] = len(bin_bytes)
        pkg_info["sizeMiB"] = round(len(bin_bytes) / BYTES_PER_MIB, 3)
        report["summary"]["totalPackBytes"] += len(bin_bytes)

        if len(bin_bytes) > max_bytes:
            errors.append(
                f"Package {pack_id} exceeds Cloudflare {max_pack_mib:.1f} MiB limit: "
                f"{len(bin_bytes) / BYTES_PER_MIB:.2f} MiB ({len(bin_bytes)} bytes)"
            )
        elif len(bin_bytes) >= warn_bytes:
            warnings.append(
                f"Package {pack_id} is approaching {max_pack_mib:.1f} MiB limit "
                f"(>= {warn_pack_mib:.1f} MiB): {len(bin_bytes) / BYTES_PER_MIB:.2f} MiB"
            )

        actual_idx_sha = hashlib.sha256(idx_bytes).hexdigest()
        actual_bin_sha = hashlib.sha256(bin_bytes).hexdigest()
        if item.get("indexSha256") and actual_idx_sha != item["indexSha256"]:
            errors.append(f"Corrupted index SHA-256 for {pack_id}: expected {item['indexSha256']}, got {actual_idx_sha}")
        if item.get("sha256") and actual_bin_sha != item["sha256"]:
            errors.append(f"Corrupted binary SHA-256 for {pack_id}: expected {item['sha256']}, got {actual_bin_sha}")
        if isinstance(item.get("byteLength"), int) and item["byteLength"] != len(bin_bytes):
            errors.append(f"Manifest byteLength mismatch for {pack_id}: manifest={item['byteLength']}, actual={len(bin_bytes)}")

        try:
            idx_obj = json.loads(idx_bytes.decode("utf-8"))
        except Exception as exc:
            errors.append(f"Invalid JSON in pack index {idx_rel}: {exc}")
            continue

        if idx_obj.get("format") != "hljodleit-bin-v1":
            errors.append(f"Invalid index format in {idx_rel}: {idx_obj.get('format')!r}")
        if idx_obj.get("packId") != pack_id:
            errors.append(f"Index packId mismatch in {idx_rel}: expected {pack_id}, got {idx_obj.get('packId')}")
        if idx_obj.get("sha256") != actual_bin_sha:
            errors.append(f"Index internal sha256 mismatch for {pack_id}")
        if idx_obj.get("byteLength") != len(bin_bytes):
            errors.append(f"Index byteLength mismatch for {pack_id}: index={idx_obj.get('byteLength')}, actual={len(bin_bytes)}")

        entries = idx_obj.get("entries")
        if not isinstance(entries, dict) or not entries:
            errors.append(f"Pack index {idx_rel} has no entries.")
            continue

        pkg_info["clipCount"] = len(entries)
        report["summary"]["assetsByPack"][pack_id] = len(entries)
        if isinstance(item.get("clipCount"), int) and item["clipCount"] != len(entries):
            errors.append(f"Manifest clipCount mismatch for {pack_id}: manifest={item['clipCount']}, actual={len(entries)}")
        if isinstance(idx_obj.get("clipCount"), int) and idx_obj["clipCount"] != len(entries):
            errors.append(f"Index clipCount mismatch for {pack_id}: index={idx_obj['clipCount']}, actual={len(entries)}")

        spans = []
        for clip_id, span in entries.items():
            if not isinstance(span, list) or len(span) < 2:
                errors.append(f"Invalid entry span for {clip_id} in {pack_id}: {span!r}")
                continue
            off, length = span[0], span[1]
            if not isinstance(off, int) or not isinstance(length, int) or off < 0:
                errors.append(f"Invalid binary offset/length for {clip_id} in {pack_id}: {span!r}")
                continue
            if length <= 0:
                errors.append(f"Empty recording (length={length}) for {clip_id} in {pack_id}")
                continue
            if off + length > len(bin_bytes):
                errors.append(
                    f"Out-of-bounds binary span for {clip_id} in {pack_id}: "
                    f"offset={off}, length={length}, packBytes={len(bin_bytes)}"
                )
                continue

            spans.append((off, off + length, clip_id))
            raw_clip = bin_bytes[off : off + length]
            fmt = detect_audio_format(raw_clip)
            if fmt not in ("mp3_id3", "mp3_frame", "wav", "ogg"):
                errors.append(f"Unsupported or unrecognized audio header ({fmt}) for {clip_id} in {pack_id}")

            all_recordings.append({"clipId": clip_id, "packId": pack_id, "byteLength": length, "format": fmt})

            if kind == "sfx":
                if clip_id in seen_sfx:
                    errors.append(f"Duplicate SFX identifier {clip_id} in {pack_id} and {seen_sfx[clip_id]}")
                seen_sfx[clip_id] = pack_id
                report["summary"]["sfxAssets"] += 1
                report["summary"]["assetsByCategory"]["sfx"] = report["summary"]["assetsByCategory"].get("sfx", 0) + 1
            else:
                if clip_id in seen_tts:
                    errors.append(f"Duplicate speech identifier {clip_id} in {pack_id} and {seen_tts[clip_id]}")
                seen_tts[clip_id] = pack_id
                report["summary"]["ttsAssets"] += 1

                parts = clip_id.split("|")
                if len(parts) < 3 or not parts[0] or not parts[1] or not parts[2]:
                    errors.append(f"Malformed speech clip identifier {clip_id!r} in {pack_id}")
                    continue
                c_lang, c_cat, c_key = parts[0], parts[1], parts[2]
                langs_seen.add(c_lang)
                keys_by_lang.setdefault(c_lang, set()).add(f"{c_cat}|{c_key}")
                report["summary"]["assetsByLanguage"][c_lang] = report["summary"]["assetsByLanguage"].get(c_lang, 0) + 1
                report["summary"]["assetsByCategory"][c_cat] = report["summary"]["assetsByCategory"].get(c_cat, 0) + 1

                if lang and c_lang != lang:
                    errors.append(f"Incorrect language package membership: {clip_id} is in {pack_id} (lang={lang})")
                if c_cat == "story":
                    expected_ch = embed_audio._classify_story_chapter(c_key, story_scene_map)
                    if chapter != expected_ch:
                        errors.append(
                            f"Incorrect story chapter package membership: {clip_id} is in {pack_id} "
                            f"(chapter={chapter}), expected chapter={expected_ch}"
                        )
                elif chapter is not None:
                    errors.append(f"Non-story clip {clip_id} placed in story chapter pack {pack_id}")

        spans.sort(key=lambda s: (s[0], s[1]))
        prev_end = 0
        for start, end, cid in spans:
            if start < prev_end:
                errors.append(f"Overlapping binary entry in {pack_id} at clip {cid} (start={start} < prevEnd={prev_end})")
            elif start > prev_end:
                warnings.append(f"Non-contiguous gap in {pack_id} before clip {cid} ({prev_end}..{start})")
            if end > prev_end:
                prev_end = end
        if prev_end != len(bin_bytes):
            warnings.append(f"Trailing unindexed bytes in {pack_id}: {len(bin_bytes) - prev_end} bytes")

    report["summary"]["packCount"] = len(packs)
    report["summary"]["totalAssets"] = report["summary"]["sfxAssets"] + report["summary"]["ttsAssets"]
    report["largestRecordings"] = sorted(all_recordings, key=lambda r: r["byteLength"], reverse=True)[:top_n]

    # Verify authoritative clipPackMap agreement when present
    if has_clip_pack_map:
        for mapped_clip, mapped_pack in clip_pack_map.items():
            if mapped_pack not in pack_id_to_meta:
                errors.append(f"clipPackMap references unknown packId {mapped_pack!r} for {mapped_clip}")
            elif seen_tts.get(mapped_clip) != mapped_pack:
                errors.append(
                    f"clipPackMap mismatch for {mapped_clip}: manifest says {mapped_pack!r}, "
                    f"actual pack is {seen_tts.get(mapped_clip)!r}"
                )
        for clip_id, actual_pack in seen_tts.items():
            if "|story|" in clip_id and clip_pack_map.get(clip_id) != actual_pack:
                errors.append(
                    f"Story clip {clip_id} in {actual_pack} is missing or mismatched in manifest clipPackMap"
                )

    # Cross-language parity check
    sorted_langs = sorted(langs_seen)
    if len(sorted_langs) >= 2:
        union_keys = set()
        for lg in sorted_langs:
            union_keys.update(keys_by_lang.get(lg, set()))
        for lg in sorted_langs:
            missing_for_lang = sorted(union_keys - keys_by_lang.get(lg, set()))
            for mk in missing_for_lang:
                errors.append(f"Missing translation for language '{lg}': {lg}|{mk}")

    # Content reference cross-checks
    referenced_sfx = set()
    referenced_tts_rel = set()  # "<cat>|<key>"

    if story_bank:
        for c in story_bank.get("clips", []):
            cid = c.get("id")
            if not cid:
                continue
            referenced_tts_rel.add(f"story|{cid}")
            for lg in sorted_langs:
                full = f"{lg}|story|{cid}"
                if full not in seen_tts:
                    report["missingReferences"]["story"].append(full)
                    errors.append(f"Missing story dialogue recording: {full}")

    content_refs = _load_game_content_references(repo_root)
    if content_refs:
        creatures = content_refs.get("creatures") or []
        for cid in creatures:
            referenced_sfx.add(cid)
            if cid not in seen_sfx:
                report["missingReferences"]["sfx"].append(cid)
                errors.append(f"Missing creature SFX recording: {cid}")
            for suffix in ("fact", "win", "win2", "wrong", "wrong2"):
                referenced_tts_rel.add(f"{cid}|{suffix}")
                for lg in sorted_langs:
                    full = f"{lg}|{cid}|{suffix}"
                    if full not in seen_tts:
                        report["missingReferences"]["creatures"].append(full)
                        errors.append(f"Missing creature speech recording: {full}")

        riddle_refs_by_lang = content_refs.get("riddleRefsByLang") or {}
        riddle_keys_by_lang = content_refs.get("riddleKeysByLang") or {}
        for lg, ref_count in sorted(riddle_refs_by_lang.items()):
            distinct = sorted(set(riddle_keys_by_lang.get(lg) or []))
            shared_count = ref_count - len(distinct)
            report["summary"]["sharedRiddleSummary"][lg] = {
                "totalReferences": ref_count,
                "distinctAudioKeys": len(distinct),
                "reusedReferences": shared_count,
            }
            if shared_count > 0:
                info.append(
                    f"Language '{lg}': {ref_count} riddle references map to {len(distinct)} distinct "
                    f"creature riddle audio keys ({shared_count} intentionally shared)."
                )
            for rel_key in distinct:
                referenced_tts_rel.add(rel_key)
                if lg in langs_seen:
                    full = f"{lg}|{rel_key}"
                    if full not in seen_tts:
                        report["missingReferences"]["riddles"].append(full)
                        errors.append(f"Missing creature riddle recording: {full}")

        for mv_id in content_refs.get("mvIds") or []:
            referenced_tts_rel.add(f"mv|{mv_id}")
            for lg in sorted_langs:
                full = f"{lg}|mv|{mv_id}"
                if full not in seen_tts:
                    report["missingReferences"]["movement"].append(full)
                    errors.append(f"Missing movement challenge recording: {full}")

        for sb_id in content_refs.get("storybookIds") or []:
            referenced_tts_rel.add(f"story|{sb_id}")
            for lg in sorted_langs:
                full = f"{lg}|story|{sb_id}"
                if full not in seen_tts:
                    report["missingReferences"]["story"].append(full)
                    errors.append(f"Missing storybook chapter reading recording: {full}")
    else:
        warnings.append("Node.js unavailable or game/content.js missing; skipped game/content.js reference cross-check.")

    # Orphan check for story & SFX (strict) and known creature keys
    if story_bank and content_refs:
        expected_story_keys = set(c["id"] for c in story_bank.get("clips", []) if c.get("id"))
        expected_story_keys.update(content_refs.get("storybookIds") or [])
        for full_id in sorted(seen_tts.keys()):
            parts = full_id.split("|", 2)
            if len(parts) == 3 and parts[1] == "story" and parts[2] not in expected_story_keys:
                report["orphanedRecordings"].append(full_id)
                warnings.append(f"Orphaned story recording not referenced in story_content_bank.json or STORYBOOK_CHAPTERS: {full_id}")
        for sfx_id in sorted(seen_sfx.keys()):
            if sfx_id not in referenced_sfx:
                report["orphanedRecordings"].append(f"sfx|{sfx_id}")
                warnings.append(f"Orphaned SFX recording not referenced by CREATURES: {sfx_id}")

    return report


def format_plain_text_report(report):
    """Format a screen-reader-friendly plain-text report (no markdown tables, no decorative emojis)."""
    s = report["summary"]
    lines = [
        "SoundSeekers Audio Catalog Validation Report",
        f"Docs directory: {report['docsDir']}",
        f"Format inspection: {report['formatInspectionMethod']} (external decoder executed: {report['decoderCheckExecuted']})",
        "",
        "Inventory Summary",
        f"- Total indexed audio assets: {s['totalAssets']}",
        f"- Speech recordings: {s['ttsAssets']}",
        f"- Creature sound effects: {s['sfxAssets']}",
        f"- Published packages: {s['packCount']}",
        f"- Total package size: {s['totalPackBytes'] / BYTES_PER_MIB:.2f} MiB ({s['totalPackBytes']} bytes)",
        f"- Size budget: warn at {report['sizeBudget']['warnPackMiB']:.1f} MiB, limit {report['sizeBudget']['maxPackMiB']:.1f} MiB",
        "",
        "Assets by Language",
    ]
    for lg, cnt in sorted(s["assetsByLanguage"].items()):
        lines.append(f"- {lg}: {cnt}")
    lines.append("")
    lines.append("Assets by Category")
    for cat, cnt in sorted(s["assetsByCategory"].items()):
        lines.append(f"- {cat}: {cnt}")
    lines.append("")
    lines.append("Packages")
    for pkg in report["packages"]:
        lines.append(
            f"- {pkg['packId']}: {pkg['clipCount']} clips, {pkg['sizeMiB']:.2f} MiB ({pkg['byteLength']} bytes)"
        )
    lines.append("")
    lines.append(f"Largest Recordings (Top {len(report['largestRecordings'])})")
    for rec in report["largestRecordings"]:
        lines.append(
            f"- {rec['clipId']} ({rec['packId']}): {rec['byteLength'] / 1024:.1f} KiB ({rec['byteLength']} bytes, {rec['format']})"
        )
    lines.append("")
    lines.append(f"Confirmed Errors: {len(report['errors'])}")
    for err in report["errors"]:
        lines.append(f"- ERROR: {err}")
    lines.append("")
    lines.append(f"Warnings: {len(report['warnings'])}")
    for w in report["warnings"]:
        lines.append(f"- WARNING: {w}")
    lines.append("")
    lines.append(f"Informational Notes: {len(report['info'])}")
    for note in report["info"]:
        lines.append(f"- INFO: {note}")
    lines.append("")
    status = "PASS" if not report["errors"] else "FAIL"
    lines.append(f"Validation Result: {status}")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Read-only validator for SoundSeekers published binary audio packs and content references."
    )
    parser.add_argument("--docs-dir", default=os.path.join(REPO_ROOT, "docs"), help="Directory containing published audio packs (default: docs/)")
    parser.add_argument("--repo-root", default=REPO_ROOT, help="Repository root containing game/ and scripts/")
    parser.add_argument("--max-pack-mib", type=float, default=DEFAULT_MAX_PACK_MIB, help="Maximum allowed single-pack size in MiB (default: 25.0)")
    parser.add_argument("--warn-pack-mib", type=float, default=DEFAULT_WARN_PACK_MIB, help="Warning threshold for single-pack size in MiB (default: 20.0)")
    parser.add_argument("--top", type=int, default=10, help="Number of largest recordings to report (default: 10)")
    parser.add_argument("--json", action="store_true", dest="json_stdout", help="Output machine-readable JSON to stdout instead of plain text")
    parser.add_argument("--json-out", default="", help="Optional path to write machine-readable JSON report")
    args = parser.parse_args(argv)

    try:
        report = validate_catalog(
            docs_dir=args.docs_dir,
            repo_root=args.repo_root,
            max_pack_mib=args.max_pack_mib,
            warn_pack_mib=args.warn_pack_mib,
            top_n=max(1, args.top),
        )
    except Exception as exc:
        print(f"FATAL: {exc}", file=sys.stderr)
        return 2

    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as jf:
            json.dump(report, jf, indent=2, ensure_ascii=False)
            jf.write("\n")

    if args.json_stdout:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        print(format_plain_text_report(report))

    return 1 if report["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
