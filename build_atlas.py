#!/usr/bin/env python3
"""
Sync Lore Markdown files and map markers from the parent Obsidian Novel vault
into atlas-web/data/atlas-data.json and atlas-web/assets/*.svg.

Strictly skips นิยาย/, raw/, Templates/, .obsidian/, .agents/, .trash/, and atlas-web/.
Uses the Python 3 standard library. New web-sized images use macOS sips.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

ATLAS_DIR = Path(__file__).resolve().parent
VAULT_DIR = ATLAS_DIR.parent
ASSETS_DIR = ATLAS_DIR / "assets"
DATA_DIR = ATLAS_DIR / "data"

WORLD_W = 2440
WORLD_H = 1100
KM_PER_PX = 7.45  # Calibrated: Westness N-S ~470px ≈ 3,500 km

ALLOWED_LORE_DIRS = [
    "ทวีป",
    "สถานที่",
    "อารยธรรม",
    "ตัวตนและพลังปฐมกาล",
    "เทพเจ้า",
    "ตัวละคร",
    "ศาสนาและความเชื่อ",
    "ยุคสมัย",
    "เหตุการณ์",
    "วัตถุสิ่งประดิษฐ์และความรู้",
    "จักรวาลวิทยาและกฎของโลก",
    "สิ่งมีชีวิต",
    "เวทมนตร์",
]

ALLOWED_ROOT_FILES = [
    "โลก world.md",
    "สารานุกรมโลก Lore Bible.md",
]

EXCLUDED_DIRS = {"นิยาย", "raw", "Templates", "atlas-web", ".obsidian", ".agents", ".trash", "canvas", "generated_images"}

CONTINENT_TRANSFORMS = {
    "westness": lambda x, y: (190.0 + ((x - 0.31) / 0.25) * 122.0, 355.0 + ((y - 0.245) / 0.585) * 340.0),
    "graceland": lambda x, y: (400.0 + ((x - 0.20) / 0.65) * 680.0, 195.0 + ((y - 0.20) / 0.68) * 485.0),
    "miska": lambda x, y: (890.0 + ((x - 0.20) / 0.65) * 370.0, 635.0 + ((y - 0.20) / 0.65) * 280.0),
    "iswa": lambda x, y: (1390.0 + ((x - 0.30) / 0.40) * 340.0, 595.0 + ((y - 0.15) / 0.80) * 395.0),
    "nornis": lambda x, y: (1190.0 + ((x - 0.15) / 0.75) * 690.0, 180.0 + ((y - 0.15) / 0.75) * 365.0),
    "donglan": lambda x, y: (1780.0 + ((x - 0.25) / 0.65) * 535.0, 535.0 + ((y - 0.25) / 0.55) * 265.0),
}

CONTINENT_FILES = {
    "westness": "maps/westness_markers.json",
    "graceland": "maps/graceland_markers.json",
    "miska": "maps/miska_markers.json",
    "iswa": "maps/iswa_markers.json",
    "nornis": "maps/nornis_markers.json",
    "donglan": "maps/donglan_markers.json",
}

CONTINENT_PRESETS = [
    {"id": "world", "nameTh": "โลกทั้งใบ", "nameEn": "World", "x": 1220, "y": 550, "zoom": -1},
    {"id": "westness", "nameTh": "เวสเนส", "nameEn": "Westness", "x": 245, "y": 500, "zoom": 1.2},
    {"id": "graceland", "nameTh": "เกรซแลนด์", "nameEn": "Graceland", "x": 760, "y": 435, "zoom": 0.6},
    {"id": "miska", "nameTh": "มิสกา", "nameEn": "Miska", "x": 1075, "y": 780, "zoom": 1.0},
    {"id": "iswa", "nameTh": "อิสวา", "nameEn": "Iswa", "x": 1560, "y": 785, "zoom": 0.9},
    {"id": "nornis", "nameTh": "นอนิส", "nameEn": "Nornis", "x": 1540, "y": 355, "zoom": 0.65},
    {"id": "donglan", "nameTh": "ตงหลาน", "nameEn": "Donglan", "x": 2030, "y": 665, "zoom": 0.85},
]

MAJOR_CAPITAL_IDS = {
    "w-lumentia",
    "w-greattree",
    "w-greatwall",
    "g-lucarian",
    "i-isvara",
    "m-miskara",
    "jinglong",
}

ROUTE_ARTICLES = (
    "ระบบเส้นทาง ถนน และการค้าโลก World Roads Trade Routes and Distance System",
    "โครงข่ายถนนหลวงและระยะทางระหว่างเมืองทวีปเวสเนส Westness Trunk Roads and City Distances",
)
ROUTE_REGIONS = {
    "3.2": "graceland", "3.3": "miska", "3.4": "iswa", "3.5": "nornis", "3.6": "donglan",
}


def route_text(value: str, lore: dict, link_index: dict) -> str:
    def link_label(match: re.Match) -> str:
        target, separator, label = match[1].replace("\\|", "|").partition("|")
        if separator:
            return label.strip()
        entry = lore.get(link_index.get(target.lower(), {}).get("loreId"))
        return entry["titleTh"] if entry else target.strip()

    value = re.sub(r"\[\[([^\]]+)\]\]", link_label, value)
    value = re.sub(r"<br\s*/?>", " · ", value).replace("`", "").replace("*", "")
    return re.sub(r"\s+", " ", value).strip()


def build_routes(lore: dict, link_index: dict) -> list[dict]:
    routes = []
    for index, stem in enumerate(ROUTE_ARTICLES):
        article = next((entry for entry in lore.values() if entry["stem"] == stem), None)
        if not article or article["canonStatus"] != "canon":
            continue
        region = None
        for line in article["bodyMarkdown"].splitlines():
            if re.match(r"^#{2,3} ", line):
                section = line.split()[1].rstrip(".")
                if index == 1:
                    region = "westness" if section in {"3.1", "3.2"} else None
                else:
                    region = "trade" if section == "4" else ROUTE_REGIONS.get(section)
            if not region or not line.startswith("| **"):
                continue
            cells = split_markdown_table_row(line)
            trade = region == "trade"
            endpoints = cells[1] if trade else cells[0]
            if "↔" not in endpoints or len(cells) < 5:
                continue
            sides = []
            for side in endpoints.split("↔", 1):
                sides.append([
                    link_index.get(target.lower(), {}).get("pinId")
                    for target in extract_wikilinks(side)
                ])
            distance = cells[2] if trade or region != "westness" else cells[1]
            travel_type = "sea" if trade or cells[1].startswith("เดินเรือ") else "land"
            if trade and "คาราวาน" in cells[0]:
                travel_type = "land"
            if {pin for side in sides for pin in side} == {"w-riverland", "w-lumentia"}:
                travel_type = "water"
            if trade:
                details = cells[3:]
            elif region == "westness":
                details = [f"{label} {cell}" for label, cell in zip(("ม้าผลัด", "เดินเท้า / ทหารราบ", "เกวียน", "เรือ / เรเวน"), cells[2:]) if not cell.startswith("—")]
            else:
                details = [cells[1], *cells[3:]]
            routes.append({
                "region": region,
                "type": travel_type,
                "title": route_text(cells[0], lore, link_index),
                "description": route_text(endpoints, lore, link_index) if trade else "",
                "distance": route_text(distance.split("→", 1)[-1], lore, link_index),
                "details": [route_text(cell, lore, link_index) for cell in details],
                "source": article["id"],
                "from": sorted({pin for pin in sides[0] if pin}),
                "to": sorted({pin for pin in sides[1] if pin}),
            })
    return routes


def slugify_id(text: str) -> str:
    cleaned = re.sub(r"[^\w\u0E00-\u0E7F-]+", "-", text.strip().lower())
    cleaned = re.sub(r"-{2,}", "-", cleaned).strip("-")
    return cleaned or "entry"


def split_bilingual_title(raw_title: str) -> tuple[str, str]:
    title = raw_title.strip()
    m = re.match(r"^(.+?)\s*\(([^()]+)\)\s*$", title)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    # Handle filename style "ลูเมนเทีย Lumentia"
    m2 = re.match(r"^([\u0E00-\u0E7F\s\d\-\.]+?)\s+([A-Za-z][A-Za-z0-9\s\-\'&\.\(\)]+)$", title)
    if m2:
        return m2.group(1).strip(), m2.group(2).strip()
    return title, ""


def parse_frontmatter(text: str) -> tuple[list[str], str]:
    tags: list[str] = []
    if not text.startswith("---"):
        return tags, text
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n?", text, flags=re.DOTALL)
    if not m:
        return tags, text
    fm_body = m.group(1)
    rest = text[m.end():]
    in_tags = False
    for line in fm_body.splitlines():
        stripped = line.strip()
        if stripped.startswith("tags:"):
            in_tags = True
            inline = stripped[len("tags:"):].strip()
            if inline.startswith("[") and inline.endswith("]"):
                for t in inline[1:-1].split(","):
                    t_clean = t.strip().strip("\"'")
                    if t_clean:
                        tags.append(t_clean)
                in_tags = False
            continue
        if in_tags:
            if stripped.startswith("- "):
                t_clean = stripped[2:].strip().strip("\"'")
                if t_clean:
                    tags.append(t_clean)
            elif stripped and not stripped.startswith("#"):
                in_tags = False
    return tags, rest


def split_markdown_table_row(line: str) -> list[str]:
    """Split a Markdown table row on unescaped '|' outside [[...]] wikilinks."""
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|") and not s.endswith("\\|"):
        s = s[:-1]
    cells: list[str] = []
    buf: list[str] = []
    wiki_depth = 0
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if ch == "\\" and i + 1 < n and s[i + 1] == "|":
            buf.append("|")
            i += 2
            continue
        if s[i:i + 2] == "[[":
            wiki_depth += 1
            buf.append("[[")
            i += 2
            continue
        if s[i:i + 2] == "]]" and wiki_depth > 0:
            wiki_depth -= 1
            buf.append("]]")
            i += 2
            continue
        if ch == "|" and wiki_depth == 0:
            cells.append("".join(buf).strip())
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    cells.append("".join(buf).strip())
    return cells


def parse_infobox(lines: list[str]) -> tuple[list[dict[str, str]], set[int]]:
    """Extract the first Markdown table as Infobox and return consumed line indices."""
    infobox: list[dict[str, str]] = []
    consumed: set[int] = set()
    n = len(lines)
    i = 0
    while i < n:
        line = lines[i].strip()
        if line.startswith("|") and "|" in line[1:]:
            # Check if next line is separator | :--- | :--- |
            if i + 1 < n and re.match(r"^\|\s*:?-{2,}:?\s*\|", lines[i + 1].strip()):
                header_cells = split_markdown_table_row(line)
                is_infobox = any(
                    k in header_cells[0].lower()
                    for k in ("ข้อมูลสำคัญ", "infobox", "คุณสมบัติ", "รายละเอียด")
                ) or len(header_cells) == 2
                if is_infobox:
                    consumed.add(i)
                    consumed.add(i + 1)
                    j = i + 2
                    while j < n and lines[j].strip().startswith("|"):
                        row_line = lines[j].strip()
                        consumed.add(j)
                        cells = split_markdown_table_row(row_line)
                        if len(cells) >= 2:
                            label = re.sub(r"\*\*(.+?)\*\*", r"\1", cells[0]).strip()
                            value = " | ".join(cells[1:]).strip()
                            if label:
                                infobox.append({"label": label, "value": value})
                        j += 1
                    break
        i += 1
    return infobox, consumed


def extract_wikilinks(text: str) -> list[str]:
    links: list[str] = []
    seen: set[str] = set()
    # Ignore image embeds ![[...]]
    for m in re.finditer(r"(?<!!)\[\[([^\[\]]+)\]\]", text):
        target = re.split(r"\\?\|", m.group(1), maxsplit=1)[0]
        raw = target.split("#", 1)[0].rstrip("\\").strip()
        if raw and raw not in seen:
            seen.add(raw)
            links.append(raw)
    return links


def parse_markdown_file(md_path: Path) -> dict:
    rel_path = md_path.relative_to(VAULT_DIR).as_posix()
    raw_text = md_path.read_text(encoding="utf-8", errors="replace")
    tags, body = parse_frontmatter(raw_text)

    # Remove Obsidian image embeds ![[...]]
    body = re.sub(r"!\[\[[^\]]+\]\]\s*", "", body)

    lines = body.splitlines()
    title = md_path.stem
    title_idx = None
    for idx, line in enumerate(lines):
        m = re.match(r"^#\s+(.+)$", line.strip())
        if m:
            title = m.group(1).strip()
            title_idx = idx
            break

    if title_idx is not None:
        lines[title_idx] = ""

    # Separate footnotes section (## ... หมายเหตุและเชิงอรรถ ...)
    footnotes: list[dict[str, str]] = []
    fn_start = None
    for idx, line in enumerate(lines):
        if re.match(r"^##\s+.*หมายเหตุและเชิงอรรถ", line.strip()):
            fn_start = idx
            break

    if fn_start is not None:
        fn_lines = lines[fn_start:]
        lines = lines[:fn_start]
        current_id = None
        current_buf: list[str] = []
        for fl in fn_lines:
            fm = re.match(r"^\[\^([^\]]+)\]:\s*(.*)$", fl.strip())
            if fm:
                if current_id is not None:
                    footnotes.append({"id": current_id, "text": " ".join(current_buf).strip()})
                current_id = fm.group(1).strip()
                current_buf = [fm.group(2).strip()]
            elif current_id is not None and fl.strip() and not fl.strip().startswith("##"):
                current_buf.append(fl.strip())
        if current_id is not None:
            footnotes.append({"id": current_id, "text": " ".join(current_buf).strip()})

    infobox, consumed_rows = parse_infobox(lines)
    body_lines = [ln for idx, ln in enumerate(lines) if idx not in consumed_rows]
    body_clean = "\n".join(body_lines).strip()
    body_clean = re.sub(r"\n{3,}", "\n\n", body_clean)

    # Lead paragraph: first non-heading, non-empty paragraph
    lead = ""
    for para in body_clean.split("\n\n"):
        p = para.strip()
        if not p or p.startswith("#") or p.startswith("|") or p.startswith(">") or p == "---":
            continue
        lead = re.sub(r"\[\^[^\]]+\]", "", p).strip()
        break

    # Determine Canon status
    tags_lower = {t.lower() for t in tags}
    fn_joined = " ".join(f["text"] for f in footnotes).lower()
    if "proposal" in tags_lower and "canon" not in tags_lower:
        canon_status = "proposal"
    elif "canon" in tags_lower:
        canon_status = "mixed" if "proposal" in fn_joined else "canon"
    elif "proposal" in fn_joined and "canon" not in fn_joined:
        canon_status = "proposal"
    elif "canon" in fn_joined:
        canon_status = "mixed" if "proposal" in fn_joined else "canon"
    else:
        canon_status = "canon"

    title_th, title_en = split_bilingual_title(title)
    stem_th, stem_en = split_bilingual_title(md_path.stem)
    if not title_en and stem_en:
        title_en = stem_en

    folder = rel_path.split("/", 1)[0] if "/" in rel_path else "ทั่วไป"
    entry_id = slugify_id(md_path.stem)

    return {
        "id": entry_id,
        "stem": md_path.stem,
        "title": title,
        "titleTh": title_th,
        "titleEn": title_en,
        "path": rel_path,
        "folder": folder,
        "tags": tags,
        "canonStatus": canon_status,
        "lead": lead,
        "infobox": infobox,
        "bodyMarkdown": body_clean,
        "footnotes": footnotes,
        "links": extract_wikilinks(raw_text),
    }


def sync_lore_images(entries: dict[str, dict]) -> None:
    """Publish only artwork explicitly embedded or exactly named for a public lore note."""
    source_dir = VAULT_DIR / "generated_images"
    if not source_dir.is_dir():
        return
    suffixes = {".png", ".jpg", ".jpeg", ".webp"}
    files = sorted(
        p for p in source_dir.iterdir()
        if p.suffix.lower() in suffixes and p.is_file() and not p.is_symlink()
    )
    key = lambda value: unicodedata.normalize("NFC", value).casefold()
    by_name = {key(path.name): path for path in files}
    by_stem: dict[str, list[Path]] = {}
    for path in files:
        by_stem.setdefault(key(path.stem), []).append(path)

    media = ASSETS_DIR / "lore"
    for entry in entries.values():
        text = (VAULT_DIR / entry["path"]).read_text(encoding="utf-8", errors="replace")
        embeds = re.findall(r"!\[\[([^\[\]|]+)(?:\|[^\]]*)?\]\]", text)
        linked_images = (by_name.get(key(Path(target.strip()).name)) for target in embeds)
        source = next((path for path in linked_images if path is not None), None)
        candidates = by_stem.get(key(entry["stem"]), [])
        if source is None and len(candidates) == 1:
            source = candidates[0]
        if source is None:
            continue
        photo_id = hashlib.sha256(source.read_bytes()).hexdigest()[:20]
        media.mkdir(parents=True, exist_ok=True)
        target = media / f"{photo_id}.jpg"
        if not target.is_file():
            sips = shutil.which("sips")
            if not sips:
                raise RuntimeError("New lore images need sips to generate web-sized JPEG files.")
            temporary = media / f".{photo_id}.jpg"
            try:
                subprocess.run(
                    [sips, "-s", "format", "jpeg", "-s", "formatOptions", "85", "-Z", "720",
                     str(source), "--out", str(temporary)],
                    check=True, capture_output=True,
                )
                temporary.replace(target)
            finally:
                temporary.unlink(missing_ok=True)
        entry["image"] = target.relative_to(ATLAS_DIR).as_posix()


def classify_pin(marker_id: str, tooltip: str, lore_entry: dict | None, is_world_continent: bool) -> str:
    if is_world_continent:
        return "continent"
    text = (tooltip + " " + " ".join(lore_entry["tags"] if lore_entry else [])).lower()
    if "capital" in text or "เมืองหลวง" in text or "มหานคร" in text or "นครหลวง" in text:
        return "capital"
    if any(k in text for k in ("กำแพง", "ป้อม", "ปราการ", "fort", "wall", "gate", "ด่าน", "อารามป้อม")):
        return "fortress"
    if any(k in text for k in ("เมืองท่า", "port", "harbor", "อู่ต่อเรือ")):
        return "port"
    if any(k in text for k in ("มหาพฤกษา", "ทะเลสาบ", "แหลม", "อคาเดมี่", "โบราณสถาน", "หอ", "เจดีย์", "ลอยฟ้า", "landmark", "wonder")):
        return "landmark"
    return "city"


def determine_min_zoom(pin_id: str, category: str) -> float:
    if category == "continent":
        return -1.0
    if category == "capital" or pin_id in MAJOR_CAPITAL_IDS:
        return 0.0
    return 0.5


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Copy SVG assets
    src_textured = VAULT_DIR / "maps/world_map_six_continents_textured.svg"
    src_flat = VAULT_DIR / "maps/world_map_six_continents.svg"
    if src_textured.exists():
        shutil.copy2(src_textured, ASSETS_DIR / "world_map_textured.svg")
    if src_flat.exists():
        shutil.copy2(src_flat, ASSETS_DIR / "world_map_flat.svg")

    # 2. Index allowed Lore Markdown files
    md_files: list[Path] = []
    for dname in ALLOWED_LORE_DIRS:
        dpath = VAULT_DIR / dname
        if dpath.is_dir():
            for p in sorted(dpath.rglob("*.md")):
                if any(part in EXCLUDED_DIRS for part in p.parts):
                    continue
                md_files.append(p)

    for fname in ALLOWED_ROOT_FILES:
        fpath = VAULT_DIR / fname
        if fpath.is_file():
            md_files.append(fpath)

    lore_by_id: dict[str, dict] = {}
    path_to_lore_id: dict[str, str] = {}
    alias_to_lore_id: dict[str, str] = {}

    for md_path in md_files:
        entry = parse_markdown_file(md_path)
        eid = entry["id"]
        if eid in lore_by_id:
            # Disambiguate rare collision
            eid = slugify_id(entry["path"])
            entry["id"] = eid
        lore_by_id[eid] = entry
        path_to_lore_id[entry["path"]] = eid

        # Register aliases for wikilink resolution
        rel_no_ext = entry["path"][:-3] if entry["path"].endswith(".md") else entry["path"]
        candidates = [
            rel_no_ext,
            entry["stem"],
            entry["title"],
            entry["titleTh"],
            entry["titleEn"],
            re.sub(r"\s*\([^)]+\)\s*", "", entry["title"]).strip(),
        ]
        for cand in candidates:
            key = cand.strip().lower()
            if key and key not in alias_to_lore_id:
                alias_to_lore_id[key] = eid

    sync_lore_images(lore_by_id)

    # 3. Load pin overrides
    overrides_path = DATA_DIR / "pin_overrides.json"
    pin_overrides: dict[str, dict] = {}
    if overrides_path.exists():
        try:
            loaded = json.loads(overrides_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                pin_overrides = loaded
        except json.JSONDecodeError:
            pin_overrides = {}

    pins: list[dict] = []
    lore_to_pin: dict[str, str] = {}

    # 3a. World-level continent & key pins
    world_json_path = VAULT_DIR / "maps/world_six_continents_markers.json"
    if world_json_path.exists():
        wdata = json.loads(world_json_path.read_text(encoding="utf-8"))
        for m in wdata.get("markers", []):
            mid = m["id"]
            if mid == "world-greattree":
                # Deduplicate: Westness markers already project w-greattree cleanly
                continue
            wx = float(m["x"]) * WORLD_W
            wy = float(m["y"]) * WORLD_H
            if mid in pin_overrides:
                wx = float(pin_overrides[mid].get("x", wx))
                wy = float(pin_overrides[mid].get("y", wy))

            link_path = m.get("link", "")
            lore_id = path_to_lore_id.get(link_path)
            lore_entry = lore_by_id.get(lore_id) if lore_id else None
            is_continent = link_path.startswith("ทวีป/")
            cat = classify_pin(mid, m.get("tooltip", ""), lore_entry, is_continent)
            tooltip = m.get("tooltip", "")
            name_th, name_en = split_bilingual_title(
                lore_entry["title"] if lore_entry else tooltip.split("—")[0].strip()
            )
            cont_key = mid.replace("world-", "") if is_continent else "graceland"
            pin_obj = {
                "id": mid,
                "x": round(wx, 2),
                "y": round(wy, 2),
                "nameTh": name_th,
                "nameEn": name_en,
                "tooltip": tooltip,
                "category": cat,
                "continent": cont_key,
                "minZoom": determine_min_zoom(mid, cat),
                "canonStatus": lore_entry["canonStatus"] if lore_entry else "canon",
                "loreId": lore_id,
            }
            pins.append(pin_obj)
            if lore_id and lore_id not in lore_to_pin:
                lore_to_pin[lore_id] = mid

    # 3b. Project all 6 continent marker files
    for cont_key, rel_json in CONTINENT_FILES.items():
        jpath = VAULT_DIR / rel_json
        if not jpath.exists():
            continue
        cdata = json.loads(jpath.read_text(encoding="utf-8"))
        transform = CONTINENT_TRANSFORMS[cont_key]
        for m in cdata.get("markers", []):
            mid = m["id"]
            wx, wy = transform(float(m["x"]), float(m["y"]))
            wx = max(10.0, min(WORLD_W - 10.0, wx))
            wy = max(10.0, min(WORLD_H - 10.0, wy))
            if mid in pin_overrides:
                wx = float(pin_overrides[mid].get("x", wx))
                wy = float(pin_overrides[mid].get("y", wy))

            link_path = m.get("link", "")
            lore_id = path_to_lore_id.get(link_path)
            if not lore_id and link_path:
                stem = Path(link_path).stem.lower()
                lore_id = alias_to_lore_id.get(stem)
            lore_entry = lore_by_id.get(lore_id) if lore_id else None
            tooltip = m.get("tooltip", "")
            cat = classify_pin(mid, tooltip, lore_entry, False)
            name_th, name_en = split_bilingual_title(
                lore_entry["title"] if lore_entry else tooltip.split("—")[0].strip()
            )
            pin_obj = {
                "id": mid,
                "x": round(wx, 2),
                "y": round(wy, 2),
                "nameTh": name_th,
                "nameEn": name_en,
                "tooltip": tooltip,
                "category": cat,
                "continent": cont_key,
                "minZoom": m.get("minZoom", determine_min_zoom(mid, cat)),
                "canonStatus": lore_entry["canonStatus"] if lore_entry else "proposal",
                "loreId": lore_id,
            }
            pins.append(pin_obj)
            if lore_id and lore_id not in lore_to_pin:
                lore_to_pin[lore_id] = mid

    # 4. Build linkIndex mapping normalized wikilink text -> {loreId, pinId}
    link_index: dict[str, dict[str, str | None]] = {}
    for alias, lid in alias_to_lore_id.items():
        link_index[alias] = {
            "loreId": lid,
            "pinId": lore_to_pin.get(lid),
        }

    output = {
        "meta": {
            "width": WORLD_W,
            "height": WORLD_H,
            "kmPerPx": KM_PER_PX,
            "pinCount": len(pins),
            "loreCount": len(lore_by_id),
            "generatedAt": datetime.now(timezone.utc).isoformat(),
        },
        "continents": CONTINENT_PRESETS,
        "pins": pins,
        "routes": build_routes(lore_by_id, link_index),
        "lore": lore_by_id,
        "linkIndex": link_index,
    }

    out_path = DATA_DIR / "atlas-data.json"
    out_path.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Generated {out_path} with {len(pins)} pins and {len(lore_by_id)} lore entries.")


if __name__ == "__main__":
    main()
