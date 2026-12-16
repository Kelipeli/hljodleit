#!/usr/bin/env python3
"""Developer-facing utility for creating a new SoundSeekers creature draft from the template.

Default operation is a read-only preview with audio checklist and draft validation.
Writing a draft file requires explicit --apply and never overwrites existing files
or duplicates an existing production creature ID.
"""

import argparse
import copy
import json
import os
import sys

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts import validate_creatures as vc  # noqa: E402


TEMPLATE_PATH = os.path.join(REPO_ROOT, "creatures", "template.creature.json")


def build_creature_draft(
    creature_id,
    name_is,
    name_en,
    name_da,
    collection="core",
    interval_ms=2200,
    template_path=TEMPLATE_PATH,
    existing_ids=None,
):
    """Build a structured creature draft dict from template.creature.json."""
    cid = str(creature_id or "").strip()
    if not vc.CREATURE_ID_RE.match(cid) or cid == "replace_with_permanent_id":
        raise ValueError(f"Invalid permanent creature ID {cid!r}. Use lowercase letters, digits, underscores (2-24 chars).")
    if existing_ids and cid in existing_ids:
        raise ValueError(f"Creature ID {cid!r} already exists in the production catalog.")
    if not str(name_is or "").strip() or not str(name_en or "").strip() or not str(name_da or "").strip():
        raise ValueError("Localized names are required for all three languages (--name-is, --name-en, --name-da).")

    with open(template_path, "r", encoding="utf-8") as tf:
        draft = copy.deepcopy(json.load(tf))

    draft["status"] = "draft"
    draft["id"] = cid
    draft["collection"] = str(collection or "core").strip() or "core"
    draft["sfxId"] = cid
    draft["intervalMs"] = int(interval_ms)
    draft["names"] = {
        "is": str(name_is).strip(),
        "en": str(name_en).strip(),
        "da": str(name_da).strip(),
    }
    draft["audio"] = {
        "sfx": f"sfx|{cid}",
        "speechKeys": list(vc.REQUIRED_SPEECH_KEYS),
        "audioStatus": "placeholder",
    }
    return draft


def create_creature_file(draft, out_path):
    """Write a creature draft JSON file without overwriting existing files."""
    if os.path.exists(out_path):
        raise ValueError(f"Refusing to overwrite existing file: {out_path}")
    parent = os.path.dirname(os.path.abspath(out_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as wf:
        json.dump(draft, wf, indent=2, ensure_ascii=False)
        wf.write("\n")
    return os.path.abspath(out_path)


def format_plain_text(draft, checklist, validation_errs, validation_warns, written_path=None):
    lines = [
        f"SoundSeekers Creature Authoring Utility ({'applied' if written_path else 'preview'})",
        f"- Permanent ID: {draft['id']}",
        f"- Collection: {draft['collection']}",
        f"- Status: {draft['status']}",
        f"- Names: is={draft['names']['is']} | en={draft['names']['en']} | da={draft['names']['da']}",
        f"- Call interval: {draft['intervalMs']} ms",
        "",
        "Required Audio Recording Checklist",
        f"- Sound effect ({len(checklist['sfx'])}): {', '.join(checklist['sfx'])}",
        f"- Core speech ({len(checklist['speech'])}): {', '.join(checklist['speech'])}",
        f"- Riddle speech ({len(checklist['riddles'])}): {', '.join(checklist['riddles'])}",
        "",
        f"Draft Validation: {len(validation_errs)} errors, {len(validation_warns)} warnings",
    ]
    for e in validation_errs:
        lines.append(f"- ERROR: {e}")
    for w in validation_warns[:8]:
        lines.append(f"- WARNING: {w}")
    if len(validation_warns) > 8:
        lines.append(f"- WARNING: ... and {len(validation_warns) - 8} more draft checklist warnings (expected until audio is recorded).")
    lines.append("")
    if written_path:
        lines.append(f"Written draft file: {written_path}")
    else:
        lines.append("Preview only. No files were written. Pass --apply --out <path> to create the draft file.")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Create a new SoundSeekers creature draft from the template.")
    parser.add_argument("--id", required=True, dest="creature_id", help="Permanent lowercase creature ID (e.g., arctic_seal)")
    parser.add_argument("--name-is", required=True, help="Icelandic creature name")
    parser.add_argument("--name-en", required=True, help="English creature name")
    parser.add_argument("--name-da", required=True, help="Danish creature name")
    parser.add_argument("--collection", default="core", help="Optional collection ID (default: core)")
    parser.add_argument("--interval-ms", type=int, default=2200, help="Call interval in ms (800..6000, default: 2200)")
    parser.add_argument("--out", default="", help="Output file path (required with --apply)")
    parser.add_argument("--apply", action="store_true", help="Write the draft file to --out")
    parser.add_argument("--docs-dir", default=os.path.join(REPO_ROOT, "docs"), help="Published audio directory for validation")
    parser.add_argument("--json", action="store_true", dest="json_stdout", help="Output machine-readable JSON")
    args = parser.parse_args(argv)

    try:
        prod_creatures, _ = vc.load_production_catalog(REPO_ROOT)
        existing_ids = {c["id"] for c in prod_creatures if c.get("id")}
        draft = build_creature_draft(
            creature_id=args.creature_id,
            name_is=args.name_is,
            name_en=args.name_en,
            name_da=args.name_da,
            collection=args.collection,
            interval_ms=args.interval_ms,
            existing_ids=existing_ids,
        )
        audio_index = vc.load_published_audio_index(args.docs_dir)
        errs, warns, _, _ = vc.validate_single_creature(
            draft,
            mode="draft",
            audio_index=audio_index,
            existing_ids=existing_ids,
            check_existing_conflict=True,
        )
        checklist = vc.compute_required_audio_checklist(draft)
        if errs:
            raise ValueError("Draft validation failed: " + "; ".join(errs))

        written_path = None
        if args.apply:
            if not args.out:
                raise ValueError("--apply requires an explicit --out <file_path>.")
            written_path = create_creature_file(draft, args.out)
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.json_stdout:
        print(json.dumps({
            "mode": "applied" if written_path else "preview",
            "writtenPath": written_path,
            "draft": draft,
            "audioChecklist": checklist,
            "errors": errs,
            "warnings": warns,
        }, indent=2, ensure_ascii=False))
    else:
        print(format_plain_text(draft, checklist, errs, warns, written_path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
