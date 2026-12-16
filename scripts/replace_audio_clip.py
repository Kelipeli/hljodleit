#!/usr/bin/env python3
"""Safe, non-destructive local utility for inspecting and staging single audio clip replacements.

Default operation is read-only preview. Applying a replacement requires BOTH
--apply and an explicit disposable --stage-dir outside docs/ and audio_cache/.
Original master recordings and published docs/ files are never modified.
"""

import argparse
import base64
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
from scripts import validate_audio_catalog as vac  # noqa: E402


MIN_VALID_AUDIO_BYTES = 64
VALID_AUDIO_FORMATS = ("mp3_id3", "mp3_frame", "wav", "ogg")


def probe_duration_seconds(file_path):
    """Return audio duration in seconds via ffprobe if available, else None."""
    if not shutil.which("ffprobe") or not os.path.isfile(file_path):
        return None
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                file_path,
            ],
            capture_output=True,
            text=True,
            check=True,
            timeout=10,
        )
        val = float(res.stdout.strip())
        return round(val, 3) if val > 0 else None
    except Exception:
        return None


def lookup_clip(clip_id, docs_dir):
    """Locate an existing clip across published binary packages by its stable identifier."""
    manifest_path = os.path.join(docs_dir, embed_audio.AUDIO_PACKS_MANIFEST)
    if not os.path.isfile(manifest_path):
        raise FileNotFoundError(f"Missing published audio manifest: {manifest_path}")
    with open(manifest_path, "r", encoding="utf-8") as mf:
        manifest = json.load(mf)

    raw_id = str(clip_id or "").strip()
    is_sfx_prefix = raw_id.startswith("sfx|")
    lookup_key = raw_id[4:] if is_sfx_prefix else raw_id

    for item in manifest.get("packs") or []:
        idx_path = os.path.join(docs_dir, item["indexUrl"])
        bin_path = os.path.join(docs_dir, item["binUrl"])
        with open(idx_path, "r", encoding="utf-8") as f_idx:
            idx_obj = json.load(f_idx)
        entries = idx_obj.get("entries") or {}
        if item.get("kind") == "sfx":
            if lookup_key in entries and (is_sfx_prefix or "|" not in raw_id):
                off, length = entries[lookup_key]
                with open(bin_path, "rb") as f_bin:
                    f_bin.seek(off)
                    cur_bytes = f_bin.read(length)
                return {
                    "clipId": lookup_key,
                    "displayId": f"sfx|{lookup_key}",
                    "kind": "sfx",
                    "lang": None,
                    "category": "sfx",
                    "chapter": None,
                    "packId": item["packId"],
                    "packByteLength": item.get("byteLength", 0),
                    "byteLength": length,
                    "sha256": hashlib.sha256(cur_bytes).hexdigest(),
                    "format": vac.detect_audio_format(cur_bytes),
                    "rawBytes": cur_bytes,
                    "manifestItem": item,
                }
        else:
            if not is_sfx_prefix and lookup_key in entries:
                off, length = entries[lookup_key]
                with open(bin_path, "rb") as f_bin:
                    f_bin.seek(off)
                    cur_bytes = f_bin.read(length)
                parts = lookup_key.split("|", 2)
                return {
                    "clipId": lookup_key,
                    "displayId": lookup_key,
                    "kind": "tts",
                    "lang": parts[0] if len(parts) >= 1 else item.get("lang"),
                    "category": parts[1] if len(parts) >= 2 else "unknown",
                    "chapter": item.get("chapter"),
                    "packId": item["packId"],
                    "packByteLength": item.get("byteLength", 0),
                    "byteLength": length,
                    "sha256": hashlib.sha256(cur_bytes).hexdigest(),
                    "format": vac.detect_audio_format(cur_bytes),
                    "rawBytes": cur_bytes,
                    "manifestItem": item,
                }
    return None


def validate_replacement_file(input_path, max_pack_mib=25.0):
    """Validate a proposed replacement audio file before staging."""
    if not input_path or not os.path.isfile(input_path):
        raise ValueError(f"Replacement file does not exist: {input_path}")
    with open(input_path, "rb") as rf:
        raw = rf.read()
    if len(raw) < MIN_VALID_AUDIO_BYTES:
        raise ValueError(
            f"Replacement file is too small ({len(raw)} bytes; minimum {MIN_VALID_AUDIO_BYTES} bytes)."
        )
    max_bytes = int(max_pack_mib * 1024 * 1024)
    if len(raw) > max_bytes:
        raise ValueError(
            f"Replacement file ({len(raw)} bytes) exceeds maximum pack size budget ({max_pack_mib:.1f} MiB)."
        )
    fmt = vac.detect_audio_format(raw)
    if fmt not in VALID_AUDIO_FORMATS:
        raise ValueError(
            f"Unsupported or invalid audio file format ({fmt}). Expected valid MP3, WAV, or OGG bytes."
        )
    return {
        "path": os.path.abspath(input_path),
        "byteLength": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "format": fmt,
        "durationSeconds": probe_duration_seconds(input_path),
        "rawBytes": raw,
    }


def _assert_safe_stage_dir(stage_dir, docs_dir, repo_root):
    stage_real = os.path.realpath(stage_dir)
    forbidden = [
        os.path.realpath(docs_dir),
        os.path.realpath(os.path.join(repo_root, "docs")),
        os.path.realpath(os.path.join(repo_root, "audio_cache")),
    ]
    for fpath in forbidden:
        try:
            common = os.path.commonpath([stage_real, fpath])
        except ValueError:
            continue
        if common == fpath:
            raise ValueError(
                f"Refusing to stage inside protected directory: {stage_dir} (matches {fpath})"
            )


def stage_replacement(clip_id, input_path, docs_dir, stage_dir, repo_root=REPO_ROOT, max_pack_mib=25.0):
    """Stage a reversible single-clip replacement in a disposable staging directory."""
    _assert_safe_stage_dir(stage_dir, docs_dir, repo_root)
    existing = lookup_clip(clip_id, docs_dir)
    if not existing:
        raise ValueError(f"Clip identifier not found in published packages: {clip_id}")

    replacement = validate_replacement_file(input_path, max_pack_mib=max_pack_mib)

    # Reconstruct full bundle from verified published packs (works without private audio_cache/)
    bundle = embed_audio.reconstruct_bundle_from_published_packs(docs_dir)
    bucket = existing["kind"]
    target_key = existing["clipId"]
    if target_key not in bundle[bucket]:
        raise ValueError(f"Reconstructed bundle missing expected key {target_key}")

    # Load original manifest to preserve untouched pack metadata and order
    with open(os.path.join(docs_dir, embed_audio.AUDIO_PACKS_MANIFEST), "r", encoding="utf-8") as mf:
        orig_manifest = json.load(mf)

    packs_out_dir = os.path.join(stage_dir, "packs")
    backup_dir = os.path.join(stage_dir, "backup")
    os.makedirs(packs_out_dir, exist_ok=True)
    os.makedirs(backup_dir, exist_ok=True)

    safe_name = re.sub(r"[^a-zA-Z0-9_.-]+", "_", existing["displayId"])
    backup_path = os.path.join(backup_dir, f"{safe_name}.orig.bin")
    with open(backup_path, "wb") as bf:
        bf.write(existing["rawBytes"])

    # Replace ONLY the target clip in memory
    bundle[bucket][target_key] = base64.b64encode(replacement["rawBytes"]).decode("ascii")

    # Rebuild ONLY the owning package; copy all unrelated packages byte-for-byte
    new_manifest_packs = []
    clip_pack_map = {}
    affected_pack_id = existing["packId"]
    new_pack_byte_length = existing["packByteLength"]
    new_pack_sha = ""

    for item in orig_manifest.get("packs") or []:
        pid = item["packId"]
        bin_name = os.path.basename(item["binUrl"])
        idx_name = os.path.basename(item["indexUrl"])

        if pid == affected_pack_id:
            with open(os.path.join(docs_dir, item["indexUrl"]), "r", encoding="utf-8") as f_idx:
                orig_idx = json.load(f_idx)
            pack_clip_map = {k: bundle[bucket][k] for k in orig_idx["entries"].keys()}
            bin_bytes, bin_sha, idx_bytes, idx_sha, idx_obj = embed_audio.build_binary_pack_bytes(
                pid,
                item["kind"],
                pack_clip_map,
                lang=item.get("lang"),
                chapter=item.get("chapter"),
            )
            if len(bin_bytes) > int(max_pack_mib * 1024 * 1024):
                raise ValueError(
                    f"Rebuilt pack {pid} ({len(bin_bytes)} bytes) exceeds {max_pack_mib:.1f} MiB budget."
                )
            with open(os.path.join(packs_out_dir, bin_name), "wb") as wf:
                wf.write(bin_bytes)
            with open(os.path.join(packs_out_dir, idx_name), "wb") as wf:
                wf.write(idx_bytes)
            new_pack_byte_length = len(bin_bytes)
            new_pack_sha = bin_sha
            updated_item = dict(item)
            updated_item["sha256"] = bin_sha
            updated_item["indexSha256"] = idx_sha
            updated_item["byteLength"] = len(bin_bytes)
            updated_item["clipCount"] = len(pack_clip_map)
            new_manifest_packs.append(updated_item)
            if item.get("chapter") is not None:
                for ck in sorted(idx_obj["entries"].keys()):
                    clip_pack_map[ck] = pid
        else:
            shutil.copy2(os.path.join(docs_dir, item["binUrl"]), os.path.join(packs_out_dir, bin_name))
            shutil.copy2(os.path.join(docs_dir, item["indexUrl"]), os.path.join(packs_out_dir, idx_name))
            new_manifest_packs.append(dict(item))
            if item.get("chapter") is not None:
                with open(os.path.join(docs_dir, item["indexUrl"]), "r", encoding="utf-8") as f_idx:
                    other_idx = json.load(f_idx)
                for ck in sorted((other_idx.get("entries") or {}).keys()):
                    clip_pack_map[ck] = pid

    canonical_audio_str = json.dumps(
        {"sfx": bundle.get("sfx", {}), "tts": bundle.get("tts", {})},
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    new_audio_sha = hashlib.sha256(canonical_audio_str.encode("utf-8")).hexdigest()[:10]
    new_manifest = dict(orig_manifest)
    new_manifest["audioSha"] = new_audio_sha
    new_manifest["packs"] = new_manifest_packs
    new_manifest["clipPackMap"] = clip_pack_map

    manifest_out = os.path.join(packs_out_dir, embed_audio.AUDIO_PACKS_MANIFEST)
    with open(manifest_out, "wb") as mf:
        mf.write(json.dumps(new_manifest, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    change_report = {
        "mode": "staged_apply",
        "clipId": existing["displayId"],
        "kind": existing["kind"],
        "lang": existing["lang"],
        "category": existing["category"],
        "affectedPackId": affected_pack_id,
        "previous": {
            "byteLength": existing["byteLength"],
            "sha256": existing["sha256"],
            "format": existing["format"],
            "packByteLength": existing["packByteLength"],
        },
        "replacement": {
            "sourcePath": replacement["path"],
            "byteLength": replacement["byteLength"],
            "sha256": replacement["sha256"],
            "format": replacement["format"],
            "durationSeconds": replacement["durationSeconds"],
            "packByteLength": new_pack_byte_length,
            "packSha256": new_pack_sha,
        },
        "deltaBytes": replacement["byteLength"] - existing["byteLength"],
        "stagedPacksDir": os.path.abspath(packs_out_dir),
        "backupOriginalPath": os.path.abspath(backup_path),
    }

    report_path = os.path.join(stage_dir, "replacement_report.json")
    with open(report_path, "w", encoding="utf-8") as rf:
        json.dump(change_report, rf, indent=2, ensure_ascii=False)
        rf.write("\n")

    return change_report


def format_report_text(rep):
    """Format a screen-reader-friendly plain-text summary."""
    lines = [
        f"SoundSeekers Audio Replacement Utility ({rep['mode']})",
        f"- Clip identifier: {rep['clipId']}",
        f"- Kind: {rep['kind']}",
        f"- Language: {rep['lang'] or 'shared (language-independent)'}",
        f"- Category: {rep['category']}",
        f"- Owning package: {rep['affectedPackId']}",
        f"- Current size: {rep['previous']['byteLength']} bytes ({rep['previous']['format']})",
        f"- Current SHA-256: {rep['previous']['sha256']}",
    ]
    if "replacement" in rep and rep["replacement"]:
        r = rep["replacement"]
        dur = f"{r['durationSeconds']} s" if r.get("durationSeconds") is not None else "unavailable (ffprobe not installed)"
        lines.extend([
            f"- Proposed file: {r['sourcePath']}",
            f"- Proposed size: {r['byteLength']} bytes ({r['format']}, delta {rep['deltaBytes']:+d} bytes)",
            f"- Proposed duration: {dur}",
            f"- Proposed SHA-256: {r['sha256']}",
        ])
    if rep["mode"] == "staged_apply":
        lines.extend([
            f"- Staged packages directory: {rep['stagedPacksDir']}",
            f"- Original clip backup: {rep['backupOriginalPath']}",
            "- Published docs/ and audio_cache/ were NOT modified.",
        ])
    elif rep["mode"] == "preview":
        lines.append("- Dry-run preview only. No files were modified. Pass --apply --stage-dir <dir> to stage.")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Inspect or safely stage a single SoundSeekers audio clip replacement by stable identifier."
    )
    parser.add_argument("--clip-id", required=True, help="Stable clip identifier (e.g., is|owl|fact, en|story|ch2t_pip_01, sfx|owl)")
    parser.add_argument("--input", default="", help="Path to proposed replacement audio file (MP3/WAV/OGG)")
    parser.add_argument("--docs-dir", default=os.path.join(REPO_ROOT, "docs"), help="Directory containing published audio packs (default: docs/)")
    parser.add_argument("--apply", action="store_true", help="Write staged replacement (requires --stage-dir and --input)")
    parser.add_argument("--stage-dir", default="", help="Explicit disposable staging directory (must not be inside docs/ or audio_cache/)")
    parser.add_argument("--max-pack-mib", type=float, default=25.0, help="Maximum single-pack size budget in MiB (default: 25.0)")
    parser.add_argument("--json", action="store_true", dest="json_stdout", help="Output machine-readable JSON")
    args = parser.parse_args(argv)

    try:
        if args.apply:
            if not args.input:
                raise ValueError("--apply requires --input <audio_file>.")
            if not args.stage_dir:
                raise ValueError("--apply requires an explicit --stage-dir <disposable_dir>.")
            rep = stage_replacement(
                clip_id=args.clip_id,
                input_path=args.input,
                docs_dir=args.docs_dir,
                stage_dir=args.stage_dir,
                max_pack_mib=args.max_pack_mib,
            )
        else:
            existing = lookup_clip(args.clip_id, args.docs_dir)
            if not existing:
                raise ValueError(f"Clip identifier not found in published packages: {args.clip_id}")
            rep = {
                "mode": "preview" if args.input else "inspect",
                "clipId": existing["displayId"],
                "kind": existing["kind"],
                "lang": existing["lang"],
                "category": existing["category"],
                "affectedPackId": existing["packId"],
                "previous": {
                    "byteLength": existing["byteLength"],
                    "sha256": existing["sha256"],
                    "format": existing["format"],
                    "packByteLength": existing["packByteLength"],
                },
            }
            if args.input:
                replacement = validate_replacement_file(args.input, max_pack_mib=args.max_pack_mib)
                rep["replacement"] = {
                    "sourcePath": replacement["path"],
                    "byteLength": replacement["byteLength"],
                    "sha256": replacement["sha256"],
                    "format": replacement["format"],
                    "durationSeconds": replacement["durationSeconds"],
                }
                rep["deltaBytes"] = replacement["byteLength"] - existing["byteLength"]
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.json_stdout:
        print(json.dumps(rep, indent=2, ensure_ascii=False))
    else:
        print(format_report_text(rep))
    return 0


if __name__ == "__main__":
    sys.exit(main())
