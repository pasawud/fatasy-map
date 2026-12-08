#!/usr/bin/env python3
"""Export the two Character Family Tree Base views without publishing note bodies."""

import json
import re

from build_atlas import DATA_DIR, VAULT_DIR, parse_frontmatter, split_bilingual_title


BASE = VAULT_DIR / "ตัวละคร/ผังเครือญาติตัวละคร Character Family Tree.base"
FIELDS = ("father", "mother", "spouses", "children", "siblings", "half_siblings", "other_relatives", "houses")
FAMILY_PROPERTY = re.compile(r"^family_(\w+):([^\n]*)((?:\n[ \t]+-[^\n]*)*)", re.MULTILINE)
LINK = re.compile(r"\[\[([^\]]+)\]\]")


def export_people():
    for folder in ("ตัวละคร", "นิยาย/02 - ตัวละคร"):
        for path in sorted((VAULT_DIR / folder).rglob("*.md")):
            if path.is_symlink():
                continue
            text = path.read_text(encoding="utf-8")
            tags, body = parse_frontmatter(text)
            if "template" in tags:
                continue
            if not text.startswith("---\n"):
                continue
            frontmatter = text.split("---", 2)[1]
            properties = {key: inline + items for key, inline, items in FAMILY_PROPERTY.findall(frontmatter)}
            if "houses" not in properties:
                continue

            title = re.search(r"^#\s+(.+)$", body, re.MULTILINE)
            th, en = split_bilingual_title(title[1] if title else path.stem)
            era = next((part.split(" - ", 1)[1] for part in path.relative_to(VAULT_DIR).parts[1:-1]
                        if re.match(r"^\d+ - ", part) and folder == "ตัวละคร"), "")
            family = {}
            for key in FIELDS:
                values = []
                for link in LINK.findall(properties.get(key, "")):
                    target, _, label = link.replace("\\|", "|").partition("|")
                    target = target.split("#", 1)[0].strip().removesuffix(".md")
                    values.append({"target": target, "label": label.strip() or target})
                family[key] = values
            yield {"stem": path.stem, "titleTh": th, "titleEn": en, "era": era,
                   "canonStatus": "proposal" if "proposal" in tags and "canon" not in tags else "canon",
                   "family": family}


def main():
    people = list(export_people())
    if len({person["stem"] for person in people}) != len(people):
        raise ValueError("Character Family Tree has duplicate filenames.")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    (DATA_DIR / "character-family-tree.base").write_bytes(BASE.read_bytes())
    (DATA_DIR / "character-family-tree.json").write_text(
        json.dumps(people, ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
    )
    print(f"Exported {len(people)} Character Family Tree records.")


if __name__ == "__main__":
    main()
