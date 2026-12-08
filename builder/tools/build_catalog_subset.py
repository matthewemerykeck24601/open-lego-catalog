#!/usr/bin/env python3
"""Build the small parts/colors/elements JSON the browser builder validates against.

Source files are the same Rebrickable CSVs used by scripts/build_db.py.
Output: builder/data/catalog.json

Usage:
    python builder/tools/build_catalog_subset.py
    python builder/tools/build_catalog_subset.py --csv-dir /path/to/unzipped/csvs
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import zipfile
from collections import defaultdict
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "catalog.json"
BASE = "https://cdn.rebrickable.com/media/downloads/"

# Rectangle bricks (h=3 plates) and plates (h=1). Long side, short side, kind.
# Part numbers were checked against Rebrickable parts.csv.
PART_SPECS = [
    ("3005", 1, 1, 3, "brick"),
    ("3004", 2, 1, 3, "brick"),
    ("3622", 3, 1, 3, "brick"),
    ("3010", 4, 1, 3, "brick"),
    ("3009", 6, 1, 3, "brick"),
    ("3008", 8, 1, 3, "brick"),
    ("3003", 2, 2, 3, "brick"),
    ("3002", 3, 2, 3, "brick"),
    ("3001", 4, 2, 3, "brick"),
    ("2456", 6, 2, 3, "brick"),
    ("3007", 8, 2, 3, "brick"),
    ("3024", 1, 1, 1, "plate"),
    ("3023", 2, 1, 1, "plate"),
    ("3623", 3, 1, 1, "plate"),
    ("3710", 4, 1, 1, "plate"),
    ("3666", 6, 1, 1, "plate"),
    ("3460", 8, 1, 1, "plate"),
    ("3022", 2, 2, 1, "plate"),
    ("3021", 3, 2, 1, "plate"),
    ("3020", 4, 2, 1, "plate"),
    ("3795", 6, 2, 1, "plate"),
    ("3034", 8, 2, 1, "plate"),
    ("3031", 4, 4, 1, "plate"),
    ("3032", 6, 4, 1, "plate"),
    ("3035", 8, 4, 1, "plate"),
    ("3958", 6, 6, 1, "plate"),
    ("3036", 8, 6, 1, "plate"),
    ("41539", 8, 8, 1, "plate"),
]

# Rebrickable color id -> BrickLink color id.
# These ids match the public BrickLink color guide for this palette.
# LDraw color codes match these Rebrickable ids for the same colors.
BRICKLINK = {
    0: 11,
    1: 7,
    2: 6,
    3: 39,
    4: 5,
    5: 47,
    6: 8,
    7: 9,
    8: 10,
    10: 36,
    14: 3,
    15: 1,
    19: 2,
    22: 24,
    25: 4,
    26: 71,
    27: 34,
    28: 69,
    29: 104,
    70: 88,
    71: 86,
    72: 85,
    73: 42,
    78: 90,
    84: 150,
    85: 89,
    92: 28,
    191: 110,
    212: 105,
    226: 103,
    272: 63,
    288: 80,
    308: 120,
    320: 59,
    321: 153,
    322: 156,
    323: 152,
    378: 48,
    379: 55,
    484: 68,
}

# Kid-facing "bright toy" palette. Still real catalog colors.
BRIGHT = {0, 1, 2, 4, 10, 14, 15, 19, 25, 27, 28, 29, 70, 71, 72}


def load_csv(name: str, csv_dir: Path | None) -> list[dict]:
    if csv_dir:
        with (csv_dir / name).open(newline="", encoding="utf-8") as f:
            return list(csv.DictReader(f))
    url = BASE + name + ".zip"
    print(f"Downloading {url}")
    with urlopen(url, timeout=120) as resp:
        data = resp.read()
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        with zf.open(name) as raw:
            text = io.TextIOWrapper(raw, encoding="utf-8")
            return list(csv.DictReader(text))


def prefer_element(part_num: str, element_ids: list[str]) -> str:
    digits = "".join(ch for ch in part_num if ch.isdigit())

    def key(e: str):
        starts = 0 if digits and e.startswith(digits) else 1
        return (starts, len(e), e)

    return sorted(element_ids, key=key)[0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv-dir", type=Path, default=None)
    args = parser.parse_args()

    parts_rows = {r["part_num"]: r for r in load_csv("parts.csv", args.csv_dir)}
    colors_rows = {int(r["id"]): r for r in load_csv("colors.csv", args.csv_dir)}
    wanted_parts = {p[0] for p in PART_SPECS}

    elements: dict[tuple[str, str], list[str]] = defaultdict(list)
    for row in load_csv("elements.csv", args.csv_dir):
        if row["part_num"] in wanted_parts and row["color_id"].lstrip("-").isdigit():
            cid = int(row["color_id"])
            if cid in BRICKLINK:
                elements[(row["part_num"], str(cid))].append(row["element_id"])

    parts = []
    for part_num, long, short, height, kind in PART_SPECS:
        src = parts_rows.get(part_num)
        if not src:
            raise SystemExit(f"Missing part {part_num} in Rebrickable parts.csv")
        parts.append(
            {
                "part_num": part_num,
                "name": src["name"],
                "ldraw": f"{part_num}.dat",
                "long": long,
                "short": short,
                "h": height,
                "kind": kind,
            }
        )

    colors = []
    for cid, bl in sorted(BRICKLINK.items()):
        src = colors_rows.get(cid)
        if not src:
            raise SystemExit(f"Missing color {cid}")
        y1 = int(src["y1"]) if src.get("y1") else None
        y2 = int(src["y2"]) if src.get("y2") else None
        groups = []
        if cid in BRIGHT:
            groups.append("bright")
        if y1 is not None and y1 <= 2003:
            groups.append("classic")
        if y1 is not None and y1 >= 2004:
            groups.append("modern")
        colors.append(
            {
                "id": cid,
                "name": src["name"],
                "rgb": src["rgb"].upper(),
                "ldraw": cid,
                "bricklink": bl,
                "y1": y1,
                "y2": y2,
                "groups": groups,
            }
        )

    element_out = {
        f"{part}|{cid}": prefer_element(part, ids)
        for (part, cid), ids in elements.items()
    }

    payload = {
        "attribution": "Data from Rebrickable (https://rebrickable.com). Free to use with attribution.",
        "note": "Subset of rectangular bricks and plates used by the imagination builder. Color ids match LDraw for this palette. bricklink is the BrickLink color id.",
        "colors": colors,
        "parts": parts,
        "elements": element_out,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT} ({OUT.stat().st_size} bytes), {len(parts)} parts, {len(colors)} colors, {len(element_out)} elements")


if __name__ == "__main__":
    main()
