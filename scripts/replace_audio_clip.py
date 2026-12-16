#!/usr/bin/env python3
"""Safe, non-destructive local utility for inspecting and staging single audio clip replacements.

Default operation is read-only preview. Applying a replacement requires BOTH
--apply and an explicit disposable --stage-dir outside docs/ and audio_cache/.
Multiple replacements into the same --stage-dir accumulate cleanly while preserving
original backups and replacement history. Original master recordings and published
docs/ files are never modified.
"""

import argparse
import base64
import datetime
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import embed_audio  # noqa: E402
from scripts import validate_audio_catalog as vac  # noqa: E402


MIN_VALID_AUDIO_BYTES = 64
VALID_AUDIO_FORMATS = ("mp3_id3", "mp3_frame", "wav", "ogg")
STAGING_STATE_FILENAME = "staging_state.json"
STAGING_FORMAT_VERSION = "hljodleit-audio-stage-v1"


def probe_duration_seconds(file_path):
    """Return verified audio duration in seconds via ffprobe/ffmpeg if available, else None."""
    probe = vac.probe_and_decode_audio(file_path)
    return probe.get("durationSeconds") if probe.get("verified") else None


def lookup_clip(clip_id, docs_dir):
    """Locate an existing clip across binary packages by its stable identifier."""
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


def validate_replacement_file(input_path, max_pack_mib=25.0, require_verified=True):
    """Validate a proposed replacement audio file structurally and via full decoding."""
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

    probe = vac.probe_and_decode_audio(input_path)
    if probe["toolsAvailable"] and not probe["verified"]:
        raise ValueError(f"Invalid or unplayable audio file: {probe['error']}")
    if not probe["toolsAvailable"] and require_verified:
        raise ValueError(
            "Audio decoding validation could not be executed because ffmpeg/ffprobe are unavailable. "
            "Cannot apply an unverified replacement."
        )

    return {
        "path": os.path.abspath(input_path),
        "byteLength": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "format": fmt,
        "verified": bool(probe["verified"]),
        "verificationTool": probe["tool"],
        "verificationNote": None if probe["verified"] else probe.get("error"),
        "codec": probe.get("codec"),
        "sampleRate": probe.get("sampleRate"),
        "channels": probe.get("channels"),
        "durationSeconds": probe.get("durationSeconds"),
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


def _load_or_init_staging_context(docs_dir, stage_dir):
    """Inspect stage_dir and either initialize from docs_dir or validate and resume an existing stage."""
    with open(os.path.join(docs_dir, embed_audio.AUDIO_PACKS_MANIFEST), "r", encoding="utf-8") as mf:
        source_manifest = json.load(mf)
    source_audio_sha = str(source_manifest.get("audioSha") or "")

    packs_dir = os.path.join(stage_dir, "packs")
    state_path = os.path.join(stage_dir, STAGING_STATE_FILENAME)

    stage_exists_nonempty = os.path.isdir(stage_dir) and any(
        not name.startswith(".tmp_tx_") for name in os.listdir(stage_dir)
    )
    if not stage_exists_nonempty:
        return {
            "resumed": False,
            "activePacksDir": docs_dir,
            "activeManifest": source_manifest,
            "state": {
                "format": STAGING_FORMAT_VERSION,
                "baseAudioSha": source_audio_sha,
                "sourceDocsDir": os.path.abspath(docs_dir),
                "currentAudioSha": source_audio_sha,
                "replacements": {},
                "history": [],
            },
        }

    # Existing non-empty staging directory MUST be complete, intact, and compatible with docs_dir
    if not os.path.isfile(state_path) or not os.path.isfile(os.path.join(packs_dir, embed_audio.AUDIO_PACKS_MANIFEST)):
        raise ValueError(
            f"Incomplete or incompatible staging directory ({stage_dir}): "
            f"missing {STAGING_STATE_FILENAME} or packs/{embed_audio.AUDIO_PACKS_MANIFEST}."
        )

    try:
        with open(state_path, "r", encoding="utf-8") as sf:
            stage_state = json.load(sf)
    except Exception as exc:
        raise ValueError(f"Corrupted {STAGING_STATE_FILENAME} in staging directory ({stage_dir}): {exc}")

    if not isinstance(stage_state, dict) or stage_state.get("format") != STAGING_FORMAT_VERSION:
        raise ValueError(f"Incompatible staging directory format in {stage_dir}: {stage_state.get('format')!r}")

    if str(stage_state.get("baseAudioSha") or "") != source_audio_sha:
        raise ValueError(
            f"Staging directory ({stage_dir}) belongs to a different source audio catalog "
            f"(stage baseAudioSha={stage_state.get('baseAudioSha')!r}, source audioSha={source_audio_sha!r})."
        )

    # Validate staged packs integrity BEFORE resuming from them
    embed_audio.reconstruct_bundle_from_published_packs(packs_dir)
    with open(os.path.join(packs_dir, embed_audio.AUDIO_PACKS_MANIFEST), "r", encoding="utf-8") as pmf:
        staged_manifest = json.load(pmf)

    return {
        "resumed": True,
        "activePacksDir": packs_dir,
        "activeManifest": staged_manifest,
        "state": stage_state,
    }


def stage_replacement(clip_id, input_path, docs_dir, stage_dir, repo_root=REPO_ROOT, max_pack_mib=25.0):
    """Stage a reversible single-clip replacement in a disposable staging directory.

    Accumulates multiple replacements cleanly when stage_dir already holds a valid stage,
    never overwrites original clip backups, and writes atomically so failures never corrupt
    an existing valid stage.
    """
    _assert_safe_stage_dir(stage_dir, docs_dir, repo_root)

    # 1. Validate replacement file thoroughly BEFORE touching or initializing stage_dir
    replacement = validate_replacement_file(input_path, max_pack_mib=max_pack_mib, require_verified=True)

    # 2. Load/validate existing stage or initialize from published docs_dir
    ctx = _load_or_init_staging_context(docs_dir, stage_dir)
    active_packs_dir = ctx["activePacksDir"]
    active_manifest = ctx["activeManifest"]
    stage_state = ctx["state"]

    # 3. Look up target clip in the active pack directory (reflects prior staged replacements)
    existing = lookup_clip(clip_id, active_packs_dir)
    if not existing:
        raise ValueError(f"Clip identifier not found in audio packages: {clip_id}")

    # 4. Reconstruct full active bundle (works without private audio_cache/)
    bundle = embed_audio.reconstruct_bundle_from_published_packs(active_packs_dir)
    bucket = existing["kind"]
    target_key = existing["clipId"]
    if target_key not in bundle[bucket]:
        raise ValueError(f"Reconstructed bundle missing expected key {target_key}")

    # Replace ONLY the target clip in memory
    bundle[bucket][target_key] = base64.b64encode(replacement["rawBytes"]).decode("ascii")

    # 5. Build updated affected pack in memory & verify size budget before writing anything
    affected_pack_id = existing["packId"]
    new_manifest_packs = []
    clip_pack_map = {}
    rebuilt_files = {}  # filename -> bytes
    new_pack_byte_length = existing["packByteLength"]
    new_pack_sha = ""

    for item in active_manifest.get("packs") or []:
        pid = item["packId"]
        bin_name = os.path.basename(item["binUrl"])
        idx_name = os.path.basename(item["indexUrl"])

        if pid == affected_pack_id:
            with open(os.path.join(active_packs_dir, item["indexUrl"]), "r", encoding="utf-8") as f_idx:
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
            rebuilt_files[bin_name] = bin_bytes
            rebuilt_files[idx_name] = idx_bytes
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
            new_manifest_packs.append(dict(item))
            if item.get("chapter") is not None:
                with open(os.path.join(active_packs_dir, item["indexUrl"]), "r", encoding="utf-8") as f_idx:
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
    new_manifest = dict(active_manifest)
    new_manifest["audioSha"] = new_audio_sha
    new_manifest["packs"] = new_manifest_packs
    new_manifest["clipPackMap"] = clip_pack_map
    new_manifest_bytes = json.dumps(new_manifest, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    # 6. Prepare transactional staging directory so partial failures never corrupt an existing stage
    os.makedirs(stage_dir, exist_ok=True)
    packs_out_dir = os.path.join(stage_dir, "packs")
    backup_dir = os.path.join(stage_dir, "backup")
    tx_dir = tempfile.mkdtemp(prefix=".tmp_tx_", dir=stage_dir)
    try:
        tx_packs = os.path.join(tx_dir, "packs")
        os.makedirs(tx_packs, exist_ok=True)

        if not ctx["resumed"]:
            for item in active_manifest.get("packs") or []:
                if item["packId"] == affected_pack_id:
                    continue
                shutil.copy2(os.path.join(docs_dir, item["binUrl"]), os.path.join(tx_packs, os.path.basename(item["binUrl"])))
                shutil.copy2(os.path.join(docs_dir, item["indexUrl"]), os.path.join(tx_packs, os.path.basename(item["indexUrl"])))

        for fname, fbytes in rebuilt_files.items():
            with open(os.path.join(tx_packs, fname), "wb") as wf:
                wf.write(fbytes)
        with open(os.path.join(tx_packs, embed_audio.AUDIO_PACKS_MANIFEST), "wb") as mf:
            mf.write(new_manifest_bytes)

        # Preserve original clip backup (never overwrite if this clip was already replaced earlier in this stage)
        os.makedirs(backup_dir, exist_ok=True)
        safe_name = re.sub(r"[^a-zA-Z0-9_.-]+", "_", existing["displayId"])
        rel_backup = os.path.join("backup", f"{safe_name}.orig.bin")
        backup_path = os.path.join(stage_dir, rel_backup)
        if not os.path.exists(backup_path):
            with open(backup_path, "wb") as bf:
                bf.write(existing["rawBytes"])

        # Commit files into stage_dir/packs/
        os.makedirs(packs_out_dir, exist_ok=True)
        for fname in os.listdir(tx_packs):
            os.replace(os.path.join(tx_packs, fname), os.path.join(packs_out_dir, fname))

        # Update cumulative staging state & replacement history
        replacements_map = stage_state.setdefault("replacements", {})
        prev_entry = replacements_map.get(existing["displayId"])
        if prev_entry:
            prev_entry["currentSha256"] = replacement["sha256"]
            prev_entry["currentByteLength"] = replacement["byteLength"]
            prev_entry["replaceCount"] = int(prev_entry.get("replaceCount", 1)) + 1
        else:
            replacements_map[existing["displayId"]] = {
                "clipId": existing["displayId"],
                "packId": affected_pack_id,
                "originalSha256": existing["sha256"],
                "originalByteLength": existing["byteLength"],
                "backupPath": rel_backup.replace("\\", "/"),
                "currentSha256": replacement["sha256"],
                "currentByteLength": replacement["byteLength"],
                "replaceCount": 1,
            }

        history = stage_state.setdefault("history", [])
        history.append({
            "step": len(history) + 1,
            "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "clipId": existing["displayId"],
            "packId": affected_pack_id,
            "previousSha256": existing["sha256"],
            "newSha256": replacement["sha256"],
            "sourcePath": replacement["path"],
        })
        stage_state["currentAudioSha"] = new_audio_sha

        state_tmp = os.path.join(tx_dir, STAGING_STATE_FILENAME)
        with open(state_tmp, "w", encoding="utf-8") as sf:
            json.dump(stage_state, sf, indent=2, ensure_ascii=False)
            sf.write("\n")
        os.replace(state_tmp, os.path.join(stage_dir, STAGING_STATE_FILENAME))
    finally:
        shutil.rmtree(tx_dir, ignore_errors=True)

    change_report = {
        "mode": "staged_apply",
        "resumedStage": ctx["resumed"],
        "stagedReplacementCount": len(stage_state["replacements"]),
        "historyLength": len(stage_state["history"]),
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
            "verified": replacement["verified"],
            "verificationTool": replacement["verificationTool"],
            "codec": replacement["codec"],
            "sampleRate": replacement["sampleRate"],
            "channels": replacement["channels"],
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
        dur = f"{r['durationSeconds']} s" if r.get("durationSeconds") is not None else "unavailable"
        status = f"verified ({r.get('verificationTool')})" if r.get("verified") else f"UNVERIFIED ({r.get('verificationNote') or 'decoder unavailable'})"
        lines.extend([
            f"- Proposed file: {r['sourcePath']}",
            f"- Proposed size: {r['byteLength']} bytes ({r['format']}, delta {rep['deltaBytes']:+d} bytes)",
            f"- Validation status: {status}",
            f"- Audio stream: codec={r.get('codec') or 'unknown'}, sampleRate={r.get('sampleRate') or 'unknown'} Hz, channels={r.get('channels') or 'unknown'}, duration={dur}",
            f"- Proposed SHA-256: {r['sha256']}",
        ])
    if rep["mode"] == "staged_apply":
        lines.extend([
            f"- Resumed existing stage: {rep.get('resumedStage', False)} (active staged clips: {rep.get('stagedReplacementCount', 1)}, history steps: {rep.get('historyLength', 1)})",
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
                replacement = validate_replacement_file(args.input, max_pack_mib=args.max_pack_mib, require_verified=False)
                rep["replacement"] = {
                    "sourcePath": replacement["path"],
                    "byteLength": replacement["byteLength"],
                    "sha256": replacement["sha256"],
                    "format": replacement["format"],
                    "verified": replacement["verified"],
                    "verificationTool": replacement["verificationTool"],
                    "verificationNote": replacement["verificationNote"],
                    "codec": replacement["codec"],
                    "sampleRate": replacement["sampleRate"],
                    "channels": replacement["channels"],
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
