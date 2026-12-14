import argparse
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


def build_docs_site(version_str, audio_sha, prev_audio_sha, web_html, bundle_obj, motion_lab_html=None):
    """Populate docs/ for GitHub Pages (lightweight docs/index.html + per-language audio packs for fast mobile load)."""
    os.makedirs(DOCS_DIR, exist_ok=True)
    with open(os.path.join(DOCS_DIR, "index.html"), "w", encoding="utf-8") as f:
        f.write(web_html)

    # Split audio into SFX (~170 KB) + 1 pack per language (~14 MB each) so mobile browsers only download/parse the active language.
    # Reuse existing docs/audio_*.json files when audio_sha is unchanged to avoid rewriting 44 MB on code-only releases.
    sfx_path = os.path.join(DOCS_DIR, "audio_sfx.json")
    lang_paths = {lang: os.path.join(DOCS_DIR, f"audio_{lang}.json") for lang in ("is", "en", "da")}
    packs_exist = os.path.exists(sfx_path) and all(os.path.exists(p) for p in lang_paths.values())
    if prev_audio_sha == audio_sha and packs_exist:
        split_summary = [f"reused unchanged audio packs ({audio_sha})"]
    else:
        with open(sfx_path, "w", encoding="utf-8") as f:
            json.dump({"sfx": bundle_obj.get("sfx", {})}, f, ensure_ascii=False, separators=(",", ":"))
        split_summary = [f"audio_sfx.json ({os.path.getsize(sfx_path) / 1024:.0f} KB)"]

        tts_all = bundle_obj.get("tts", {})
        for lang in ("is", "en", "da"):
            prefix = f"{lang}|"
            lang_tts = {k: v for k, v in tts_all.items() if k.startswith(prefix)}
            lang_path = lang_paths[lang]
            with open(lang_path, "w", encoding="utf-8") as f:
                json.dump({"tts": lang_tts}, f, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            split_summary.append(f"audio_{lang}.json ({os.path.getsize(lang_path) / 1048576:.1f} MB)")

    # Build deterministic per-pack integrity metadata for Service Worker validation
    pack_meta = {
        "audio_sfx.json": {
            "minKeys": len(bundle_obj.get("sfx", {})),
            "sha": hashlib.sha256(
                json.dumps({"sfx": bundle_obj.get("sfx", {})}, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            ).hexdigest()[:12],
        }
    }
    tts_all = bundle_obj.get("tts", {})
    for lang in ("is", "en", "da"):
        prefix = f"{lang}|"
        lang_tts = {k: v for k, v in tts_all.items() if k.startswith(prefix)}
        pack_meta[f"audio_{lang}.json"] = {
            "minKeys": len(lang_tts),
            "sha": hashlib.sha256(
                json.dumps({"tts": lang_tts}, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            ).hexdigest()[:12],
        }

    legacy_bundle = os.path.join(DOCS_DIR, "audio_bundle.json")
    if os.path.exists(legacy_bundle):
        os.remove(legacy_bundle)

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
        sw_src = re.sub(r"const AUDIO_CACHE_NAME = '[^']+';", f"const AUDIO_CACHE_NAME = 'hljodleit-audio-{audio_sha}';", sw_src, count=1)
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
    else:
        # Reconstruct master bundle cleanly from published split packs on a fresh clone
        pack_names = ("audio_sfx.json", "audio_is.json", "audio_en.json", "audio_da.json")
        reconstructed = {"sfx": {}, "tts": {}}
        for pname in pack_names:
            ppath = os.path.join(DOCS_DIR, pname)
            if not os.path.exists(ppath):
                raise FileNotFoundError(f"Missing both {BUNDLE} and {ppath}")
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
