import argparse
import base64
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess

TEMPLATE = "index.html"
BUNDLE = os.path.join("audio_cache", "audio_bundle.json")
VERSION_FILE = "version.json"
OUT_LOCAL = "soundseekers-poc.html"
OUT_DOWNLOADS = os.path.join(os.path.expanduser("~"), "Downloads", "soundseekers-poc.html")
DOCS_DIR = "docs"
GDRIVE_ROOT = r"G:\My Drive"
GDRIVE_PROJECT_DIR = os.path.join(GDRIVE_ROOT, "Hljodleit-SoundSeekers")

MARKER = "const EMBEDDED_AUDIO = /*__EMBEDDED_AUDIO__*/ { sfx: {}, tts: {} };"

_HTML_COMMENT_OR_SCRIPT_RE = re.compile(
    r"(<!--[\s\S]*?-->)|<script\b([^>]*)>([\s\S]*?)</script>",
    re.IGNORECASE,
)
_SCRIPT_SRC_ATTR_RE = re.compile(r"""\bsrc\s*=\s*(["'])([^"']+)\1""", re.IGNORECASE)
_CLOSING_SCRIPT_RE = re.compile(r"</(script)", re.IGNORECASE)


def inline_local_scripts(html_text, base_dir):
    """Inline local <script src='(engine|game)/...js'></script> tags safely without touching HTML comments."""
    base_real = os.path.realpath(base_dir)
    allowed_roots = [
        os.path.realpath(os.path.join(base_real, "engine")),
        os.path.realpath(os.path.join(base_real, "game")),
    ]

    def _replace(match):
        if match.group(1) is not None:
            return match.group(1)  # Preserve HTML comments untouched
        attrs = match.group(2) or ""
        src_match = _SCRIPT_SRC_ATTR_RE.search(attrs)
        if not src_match:
            return match.group(0)
        raw_src = src_match.group(2).strip()
        if re.match(r"^(?:https?:)?//", raw_src, re.IGNORECASE):
            return match.group(0)
        rel_src = re.sub(r"^\./", "", raw_src.replace("\\", "/"))
        resolved = os.path.realpath(os.path.join(base_real, rel_src))
        in_allowed = any(
            os.path.commonpath([resolved, root]) == root
            for root in allowed_roots
        )
        if not in_allowed or not resolved.lower().endswith(".js"):
            raise RuntimeError(
                f"Blocked local script outside engine/ or game/ (or non-.js): {raw_src}"
            )
        if not os.path.isfile(resolved):
            raise RuntimeError(f"Referenced local script not found: {raw_src} ({resolved})")
        with open(resolved, "r", encoding="utf-8") as sf:
            code = sf.read()
        safe_code = _CLOSING_SCRIPT_RE.sub(r"<\\/\1", code)
        return f"<script>/* __INLINED__: {rel_src} */\n{safe_code}\n</script>"

    return _HTML_COMMENT_OR_SCRIPT_RE.sub(_replace, html_text)


def assert_no_external_scripts(html_text, label):
    """Verify no non-comment <script src=...> tags remain in a built single-file HTML output."""
    for match in _HTML_COMMENT_OR_SCRIPT_RE.finditer(html_text):
        if match.group(1) is not None:
            continue
        attrs = match.group(2) or ""
        src_match = _SCRIPT_SRC_ATTR_RE.search(attrs)
        if src_match:
            raise RuntimeError(f"Dangling external script tag in {label}: {src_match.group(2)}")


def load_version_state():
    """Load existing semantic version metadata or initialize v1.0.0."""
    if os.path.exists(VERSION_FILE):
        with open(VERSION_FILE, "r", encoding="utf-8") as f:
            return json.load(f), False
    return {
        "major": 1,
        "minor": 0,
        "patch": 0,
        "last_content_hash": "",
        "last_built_sha256": "",
        "history": [],
    }, True


_STORY_CHAPTER_PREFIX_RE = re.compile(r"^ch(\d+)t?_")


def _classify_story_chapter(clip_id, scene_map):
    """Map a story clip_id to its chapter bucket (ch1, ch2, ..., chN) deterministically."""
    sc = str(scene_map.get(clip_id, "") or "")
    m_sc = _STORY_CHAPTER_PREFIX_RE.match(sc)
    if m_sc:
        ch_num = int(m_sc.group(1))
        if ch_num >= 1:
            return f"ch{ch_num}"
    m_cid = _STORY_CHAPTER_PREFIX_RE.match(str(clip_id or ""))
    if m_cid:
        ch_num = int(m_cid.group(1))
        if ch_num >= 1:
            return f"ch{ch_num}"
    return "ch1"


def _chapter_sort_key(ch_name):
    m = re.match(r"^ch(\d+)$", str(ch_name or ""))
    return (0, int(m.group(1))) if m else (1, str(ch_name or ""))


def build_binary_pack_bytes(pack_id, kind, clip_b64_map, lang=None, chapter=None):
    """Pack raw MP3 bytes (decoded directly from base64, zero transcoding) + deterministic JSON index."""
    buf = bytearray()
    entries = {}
    for clip_id in sorted(clip_b64_map.keys()):
        raw = base64.b64decode(clip_b64_map[clip_id])
        offset = len(buf)
        buf.extend(raw)
        entries[clip_id] = [offset, len(raw)]
    bin_bytes = bytes(buf)
    bin_sha256 = hashlib.sha256(bin_bytes).hexdigest()
    idx_obj = {
        "format": "hljodleit-bin-v1",
        "packId": pack_id,
        "kind": kind,
        "lang": lang,
        "chapter": chapter,
        "version": bin_sha256[:10],
        "sha256": bin_sha256,
        "byteLength": len(bin_bytes),
        "clipCount": len(entries),
        "entries": entries,
    }
    idx_bytes = json.dumps(idx_obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    idx_sha256 = hashlib.sha256(idx_bytes).hexdigest()
    return bin_bytes, bin_sha256, idx_bytes, idx_sha256, idx_obj


def _write_if_changed(path, expected_bytes, expected_sha256):
    if os.path.exists(path):
        with open(path, "rb") as ef:
            if hashlib.sha256(ef.read()).hexdigest() == expected_sha256:
                return False
    with open(path, "wb") as wf:
        wf.write(expected_bytes)
    return True


def build_docs_site(version_str, audio_sha, prev_audio_sha, web_html, bundle_obj, motion_lab_html=None):
    """Populate docs/ for GitHub Pages (lightweight docs/index.html + compact binary audio packs)."""
    os.makedirs(DOCS_DIR, exist_ok=True)
    with open(os.path.join(DOCS_DIR, "index.html"), "w", encoding="utf-8") as f:
        f.write(web_html)

    # Load story content bank if present to classify chapters and report honest chapter coverage
    story_scene_map = {}
    story_chapter_expected = {"ch1": [], "ch2": [], "ch3": [], "ch4": [], "ch5": []}
    story_bank_path = os.path.join("scripts", "story_content_bank.json")
    if os.path.exists(story_bank_path):
        with open(story_bank_path, "r", encoding="utf-8") as sf:
            sbank = json.load(sf)
        for c in sbank.get("clips", []):
            cid = c.get("id")
            if cid:
                story_scene_map[cid] = c.get("scene", "")
                ch = _classify_story_chapter(cid, story_scene_map)
                story_chapter_expected.setdefault(ch, []).append(cid)

    # Build compact binary packs: shared SFX, per-language core speech, and per-language story chapter packs
    pack_jobs = []
    sfx_map = bundle_obj.get("sfx", {}) or {}
    if sfx_map:
        pack_jobs.append(("audio_sfx", "sfx", None, None, sfx_map))

    tts_all = bundle_obj.get("tts", {}) or {}
    discovered_langs = []
    for base_lang in ("is", "en", "da"):
        discovered_langs.append(base_lang)
    for k in sorted(tts_all.keys()):
        if "|" in k:
            lk = k.split("|", 1)[0]
            if lk and lk not in discovered_langs:
                discovered_langs.append(lk)

    chapter_coverage = {}
    for lang in discovered_langs:
        prefix = f"{lang}|"
        core_map = {}
        ch_maps = {ch: {} for ch in story_chapter_expected.keys()}
        for k, v in tts_all.items():
            if not k.startswith(prefix):
                continue
            parts = k.split("|", 2)
            if len(parts) == 3 and parts[1] == "story":
                ch = _classify_story_chapter(parts[2], story_scene_map)
                ch_maps.setdefault(ch, {})[k] = v
            else:
                core_map[k] = v
        if core_map:
            pack_jobs.append((f"audio_{lang}_core", "tts", lang, None, core_map))
        chapter_coverage[lang] = {}
        for ch in sorted(ch_maps.keys(), key=_chapter_sort_key):
            exp_ids = story_chapter_expected.get(ch, [])
            present_ids = [cid for cid in exp_ids if f"{lang}|story|{cid}" in ch_maps[ch]]
            missing_ids = [cid for cid in exp_ids if f"{lang}|story|{cid}" not in ch_maps[ch]]
            chapter_coverage[lang][ch] = {
                "expected": len(exp_ids),
                "present": len(present_ids),
                "complete": len(exp_ids) > 0 and len(missing_ids) == 0,
                "missingCount": len(missing_ids),
            }
            if ch_maps[ch]:
                pack_jobs.append((f"audio_{lang}_story_{ch}", "tts", lang, ch, ch_maps[ch]))

    split_summary = []
    pack_meta = {}
    manifest_packs = []
    clip_pack_map = {}
    written_files = set()
    reused_count = 0

    for pack_id, kind, lang, chapter, clip_map in pack_jobs:
        bin_bytes, bin_sha, idx_bytes, idx_sha, idx_obj = build_binary_pack_bytes(
            pack_id, kind, clip_map, lang=lang, chapter=chapter
        )
        # Derive authoritative clip-to-pack ownership directly from final packed entries
        if chapter is not None:
            for packed_clip_id in sorted(idx_obj.get("entries", {}).keys()):
                clip_pack_map[packed_clip_id] = pack_id
        bin_name = f"{pack_id}.pack.bin"
        idx_name = f"{pack_id}.pack.json"
        written_files.add(bin_name)
        written_files.add(idx_name)
        w_bin = _write_if_changed(os.path.join(DOCS_DIR, bin_name), bin_bytes, bin_sha)
        w_idx = _write_if_changed(os.path.join(DOCS_DIR, idx_name), idx_bytes, idx_sha)
        if not w_bin and not w_idx:
            reused_count += 1
        else:
            sz = len(bin_bytes)
            split_summary.append(f"{bin_name} ({sz / 1048576:.1f} MB)" if sz >= 512 * 1024 else f"{bin_name} ({sz // 1024} KB)")
        pack_meta[bin_name] = {"sha256": bin_sha, "byteLength": len(bin_bytes), "kind": "bin"}
        pack_meta[idx_name] = {"sha256": idx_sha, "byteLength": len(idx_bytes), "minKeys": len(clip_map), "kind": "index"}
        manifest_packs.append({
            "packId": pack_id,
            "kind": kind,
            "lang": lang,
            "chapter": chapter,
            "binUrl": f"./{bin_name}",
            "indexUrl": f"./{idx_name}",
            "sha256": bin_sha,
            "indexSha256": idx_sha,
            "byteLength": len(bin_bytes),
            "clipCount": len(clip_map),
            "complete": True if chapter is None else bool(chapter_coverage.get(lang, {}).get(chapter, {}).get("complete", False)),
        })

    manifest_obj = {
        "format": "hljodleit-bin-manifest-v1",
        "version": version_str,
        "audioSha": audio_sha,
        "packs": manifest_packs,
        "chapterCoverage": chapter_coverage,
        "clipPackMap": clip_pack_map,
    }
    manifest_bytes = json.dumps(manifest_obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    manifest_sha = hashlib.sha256(manifest_bytes).hexdigest()
    _write_if_changed(os.path.join(DOCS_DIR, "audio_packs_manifest.json"), manifest_bytes, manifest_sha)
    pack_meta["audio_packs_manifest.json"] = {"sha256": manifest_sha, "byteLength": len(manifest_bytes), "kind": "manifest"}

    # Remove obsolete monolithic or bloated Base64 JSON packs in docs/
    for obsolete in ("audio_bundle.json", "audio_sfx.json", "audio_is.json", "audio_en.json", "audio_da.json"):
        ob_path = os.path.join(DOCS_DIR, obsolete)
        if os.path.exists(ob_path):
            os.remove(ob_path)
    # Remove any stale binary pack files no longer in pack_jobs
    for fname in os.listdir(DOCS_DIR):
        if (fname.endswith(".pack.bin") or fname.endswith(".pack.json")) and fname not in written_files:
            os.remove(os.path.join(DOCS_DIR, fname))

    if reused_count == len(pack_jobs):
        split_summary = [f"reused {reused_count} verified binary audio packs ({audio_sha})"]
    elif reused_count > 0:
        split_summary.append(f"reused {reused_count} verified binary pack(s)")

    if os.path.exists("manifest.json"):
        with open("manifest.json", "r", encoding="utf-8") as f:
            manifest = json.load(f)
        manifest["start_url"] = "./"
        with open(os.path.join(DOCS_DIR, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2, ensure_ascii=False)
            f.write("\n")

    for icon_name in ("icon-192.png", "icon-512.png"):
        if os.path.exists(icon_name):
            shutil.copy2(icon_name, os.path.join(DOCS_DIR, icon_name))

    if os.path.exists("sw.js"):
        with open("sw.js", "r", encoding="utf-8") as f:
            sw_src = f.read()
        sw_src = re.sub(r"const CACHE_NAME = '[^']+';", f"const CACHE_NAME = 'hljodleit-pwa-{version_str}';", sw_src, count=1)
        sw_src = re.sub(r"const AUDIO_CACHE_NAME = '[^']+';", f"const AUDIO_CACHE_NAME = 'hljodleit-audio-v2-{audio_sha}';", sw_src, count=1)
        sw_src = re.sub(
            r"const AUDIO_PACK_META = \{[^;]*\};",
            f"const AUDIO_PACK_META = {json.dumps(pack_meta, sort_keys=True, separators=(',', ':'))};",
            sw_src,
            count=1,
        )
        with open(os.path.join(DOCS_DIR, "sw.js"), "w", encoding="utf-8") as f:
            f.write(sw_src)

    with open(os.path.join(DOCS_DIR, ".nojekyll"), "w", encoding="utf-8") as f:
        f.write("")
    if motion_lab_html is not None:
        with open(os.path.join(DOCS_DIR, "motion-lab.html"), "w", encoding="utf-8") as f:
            f.write(motion_lab_html)
    elif os.path.exists("motion-lab.html"):
        shutil.copy2("motion-lab.html", os.path.join(DOCS_DIR, "motion-lab.html"))
    export_script = os.path.join("scripts", "export_manuals.js")
    if os.path.exists(export_script) and shutil.which("node"):
        subprocess.run(["node", export_script], check=True)
    print(f"Updated GitHub Pages folder: {DOCS_DIR}/ (index.html, {', '.join(split_summary)}, manifest.json, sw.js, .nojekyll)")


def write_gdrive_manifest(history, manifest_path):
    """Write human-readable version log (newest first) in the Google Drive folder."""
    lines = [
        "Hljóðleit / SoundSeekers — Release History",
        "==========================================",
        "",
    ]
    for entry in reversed(history):
        sha_short = entry.get("sha256", "")[:12]
        note = entry.get("note", "")
        note_part = f" | {note}" if note else ""
        lines.append(
            f"{entry['version']} | {entry['timestamp']} | {entry['filename']} | "
            f"{entry['size_kb']:.1f} KB | sha256:{sha_short}{note_part}"
        )
    with open(manifest_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


AUDIO_PACKS_MANIFEST = "audio_packs_manifest.json"


def reconstruct_bundle_from_published_packs(docs_dir=DOCS_DIR):
    """Reconstruct the full {"sfx": ..., "tts": ...} bundle from published docs/*.pack.{json,bin}."""
    manifest_path = os.path.join(docs_dir, AUDIO_PACKS_MANIFEST)
    if not os.path.exists(manifest_path):
        raise FileNotFoundError(f"Missing published audio manifest: {manifest_path}")
    with open(manifest_path, "rb") as mf:
        manifest = json.loads(mf.read().decode("utf-8"))
    packs = manifest.get("packs") or []
    if not packs:
        raise ValueError(f"Published audio manifest has no packs: {manifest_path}")
    reconstructed = {"sfx": {}, "tts": {}}
    for item in packs:
        idx_rel = item["indexUrl"]
        bin_rel = item["binUrl"]
        idx_path = os.path.join(docs_dir, idx_rel)
        bin_path = os.path.join(docs_dir, bin_rel)
        if not os.path.exists(idx_path):
            raise FileNotFoundError(f"Missing published pack index: {idx_path}")
        if not os.path.exists(bin_path):
            raise FileNotFoundError(f"Missing published pack binary: {bin_path}")
        with open(idx_path, "rb") as f_idx:
            idx_bytes = f_idx.read()
        with open(bin_path, "rb") as f_bin:
            bin_bytes = f_bin.read()
        if item.get("indexSha256") and hashlib.sha256(idx_bytes).hexdigest() != item["indexSha256"]:
            raise ValueError(f"Index SHA-256 mismatch for {idx_rel}")
        bin_sha = hashlib.sha256(bin_bytes).hexdigest()
        if item.get("sha256") and bin_sha != item["sha256"]:
            raise ValueError(f"Binary SHA-256 mismatch against manifest for {bin_rel}")
        idx_obj = json.loads(idx_bytes.decode("utf-8"))
        if idx_obj.get("sha256") != bin_sha or idx_obj.get("byteLength") != len(bin_bytes):
            raise ValueError(f"Binary metadata mismatch against index for {bin_rel}")
        entries = idx_obj.get("entries") or {}
        if len(entries) != idx_obj.get("clipCount"):
            raise ValueError(f"Clip count mismatch in {idx_rel}")
        bucket = idx_obj.get("kind") or item.get("kind")
        if bucket not in reconstructed:
            raise ValueError(f"Unsupported pack kind {bucket!r} in {idx_rel}")
        end = 0
        for clip_key, span in sorted(entries.items(), key=lambda kv: kv[1][0]):
            start, size = span[0], span[1]
            if start != end or size <= 0 or start + size > len(bin_bytes):
                raise ValueError(f"Invalid or non-contiguous clip span for {clip_key} in {bin_rel}")
            if clip_key in reconstructed[bucket]:
                raise ValueError(f"Duplicate clip key {clip_key} across published packs")
            end = start + size
            reconstructed[bucket][clip_key] = base64.b64encode(bin_bytes[start:end]).decode("ascii")
        if end != len(bin_bytes):
            raise ValueError(f"Trailing bytes in published pack {bin_rel}")
    return reconstructed


def main():
    parser = argparse.ArgumentParser(description="Build standalone Hljóðleit HTML with semantic versioning & Drive sync.")
    parser.add_argument("--bump", choices=["auto", "patch", "minor", "major", "none"], default="auto")
    parser.add_argument("--note", default="", help="Optional release note saved in version.json and versions.txt")
    parser.add_argument("--local-only", action="store_true", help="Skip copying builds to Downloads or Google Drive")
    args = parser.parse_args()

    base_dir = os.path.dirname(os.path.abspath(TEMPLATE))
    with open(TEMPLATE, "r", encoding="utf-8") as f:
        raw_html = f.read()
    html = inline_local_scripts(raw_html, base_dir)

    marker_count = html.count(MARKER)
    if marker_count != 1:
        raise RuntimeError(f"Expected exactly 1 EMBEDDED_AUDIO marker in index.html, found {marker_count}")

    motion_lab_html = None
    if os.path.exists("motion-lab.html"):
        with open("motion-lab.html", "r", encoding="utf-8") as f:
            motion_lab_html = inline_local_scripts(f.read(), base_dir)
        assert_no_external_scripts(motion_lab_html, "docs/motion-lab.html")

    if os.path.exists(BUNDLE):
        with open(BUNDLE, "r", encoding="utf-8") as f:
            bundle_str = f.read()
        bundle_obj = json.loads(bundle_str)
    elif os.path.exists(os.path.join(DOCS_DIR, AUDIO_PACKS_MANIFEST)):
        # Reconstruct master bundle cleanly from verified published binary packs on a fresh clone (BUG-010)
        bundle_obj = reconstruct_bundle_from_published_packs(DOCS_DIR)
        bundle_str = json.dumps(bundle_obj, ensure_ascii=False, separators=(",", ":"))
    else:
        # Legacy fallback for split JSON packs
        pack_names = ("audio_sfx.json", "audio_is.json", "audio_en.json", "audio_da.json")
        reconstructed = {"sfx": {}, "tts": {}}
        for pname in pack_names:
            ppath = os.path.join(DOCS_DIR, pname)
            if not os.path.exists(ppath):
                raise FileNotFoundError(f"Missing {BUNDLE}, {os.path.join(DOCS_DIR, AUDIO_PACKS_MANIFEST)}, and {ppath}")
            with open(ppath, "r", encoding="utf-8") as pf:
                part = json.load(pf)
            reconstructed["sfx"].update(part.get("sfx") or {})
            reconstructed["tts"].update(part.get("tts") or {})
        bundle_obj = reconstructed
        bundle_str = json.dumps(bundle_obj, ensure_ascii=False, separators=(",", ":"))

    canonical_audio_str = json.dumps(
        {"sfx": bundle_obj.get("sfx", {}), "tts": bundle_obj.get("tts", {})},
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    audio_sha = hashlib.sha256(canonical_audio_str.encode("utf-8")).hexdigest()[:10]
    extra_pwa = []
    for pwa_file in ("sw.js", "manifest.json"):
        if os.path.exists(pwa_file):
            with open(pwa_file, "r", encoding="utf-8") as pf:
                extra_pwa.append(pf.read())
    hash_payload = html + "\n" + (motion_lab_html or "") + "\n" + "\n".join(extra_pwa) + "\n" + bundle_str
    content_hash = hashlib.sha256(hash_payload.encode("utf-8")).hexdigest()

    state, is_initial = load_version_state()
    major = int(state.get("major", 1))
    minor = int(state.get("minor", 0))
    patch = int(state.get("patch", 0))
    changed = content_hash != state.get("last_content_hash", "")

    if is_initial:
        should_record = True
    elif args.bump == "major":
        major += 1
        minor = 0
        patch = 0
        should_record = True
    elif args.bump == "minor":
        minor += 1
        patch = 0
        should_record = True
    elif args.bump == "patch":
        patch += 1
        should_record = True
    elif args.bump == "auto" and changed:
        patch += 1
        should_record = True
    else:
        should_record = False

    version_str = f"v{major}.{minor}.{patch}"
    print(f"Building {version_str} — Embedding {len(bundle_obj['sfx'])} SFX clips and {len(bundle_obj['tts'])} TTS clips...")

    def stamp_version(doc_html):
        return (
            doc_html
            .replace('content="__APP_VERSION__"', f'content="{version_str}"')
            .replace('>__APP_VERSION__<', f'>{version_str}<')
        )

    built = stamp_version(html.replace(MARKER, f"const EMBEDDED_AUDIO = {bundle_str};", 1))
    web_html = stamp_version(html)
    assert_no_external_scripts(built, OUT_LOCAL)
    assert_no_external_scripts(web_html, os.path.join(DOCS_DIR, "index.html"))

    with open(OUT_LOCAL, "w", encoding="utf-8") as f:
        f.write(built)

    with open(OUT_LOCAL, "rb") as f:
        built_sha256 = hashlib.sha256(f.read()).hexdigest()
    size_kb = os.path.getsize(OUT_LOCAL) / 1024.0
    print(f"Wrote {OUT_LOCAL} ({size_kb:.1f} KB, sha256:{built_sha256[:12]})")

    if not args.local_only:
        os.makedirs(os.path.dirname(OUT_DOWNLOADS), exist_ok=True)
        shutil.copy2(OUT_LOCAL, OUT_DOWNLOADS)
        print(f"Copied to {OUT_DOWNLOADS} ({os.path.getsize(OUT_DOWNLOADS) / 1024:.1f} KB)")

    build_docs_site(version_str, audio_sha, state.get("last_audio_sha", ""), web_html, bundle_obj, motion_lab_html=motion_lab_html)

    state["major"] = major
    state["minor"] = minor
    state["patch"] = patch
    state["last_audio_sha"] = audio_sha
    state["last_content_hash"] = content_hash
    state["last_built_sha256"] = built_sha256

    versioned_name = f"soundseekers-poc-{version_str}.html"
    if should_record:
        state.setdefault("history", []).append({
            "version": version_str,
            "timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
            "filename": versioned_name,
            "size_kb": round(size_kb, 1),
            "sha256": built_sha256,
            "content_hash": content_hash,
            "note": args.note.strip(),
        })
    elif state.get("history") and state["history"][-1].get("version") == version_str:
        state["history"][-1]["sha256"] = built_sha256
        state["history"][-1]["size_kb"] = round(size_kb, 1)

    with open(VERSION_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)
        f.write("\n")

    if not args.local_only and os.path.isdir(GDRIVE_ROOT):
        os.makedirs(GDRIVE_PROJECT_DIR, exist_ok=True)
        gdrive_versioned = os.path.join(GDRIVE_PROJECT_DIR, versioned_name)
        gdrive_latest = os.path.join(GDRIVE_PROJECT_DIR, "soundseekers-poc-latest.html")
        shutil.copy2(OUT_LOCAL, gdrive_versioned)
        shutil.copy2(OUT_LOCAL, gdrive_latest)
        write_gdrive_manifest(state["history"], os.path.join(GDRIVE_PROJECT_DIR, "versions.txt"))
        print(f"Saved versioned build to Google Drive: {gdrive_versioned}")
        print(f"Updated latest build on Google Drive: {gdrive_latest}")
    else:
        print(f"Warning: {GDRIVE_ROOT} not mounted; skipped Google Drive sync.")


if __name__ == "__main__":
    main()
