#!/usr/bin/env python3
"""
Build a local SQLite database from the latest Rebrickable LEGO catalog CSVs,
and export a compact parts file for the static viewer.

Usage:
    python scripts/build_db.py
    python scripts/build_db.py --sample 400

Produces:
    catalog.db          SQLite database in the current working directory
    docs/parts.json     Unique parts for the GitHub Pages viewer

Requires: Python 3.9+, requests

The JSON export is one object with:
    meta.sample          false for a full export, true for --sample
    meta.parts_columns   ["part_num", "name", "category_index", "img_url",
                          "color_indexes", "color_count"]
    meta.colors_columns  ["name", "rgb"]
    meta.image_prefix    prepended to each relative img_url (empty if URLs are absolute)
    categories           category names, indexed by category_index
    colors               [name, rgb] rows, indexed by color_indexes
    parts                one row per unique part

Colors are capped (see MAX_COLORS_PER_PART). color_count is the full number
of known colors before that cap. img_url is a Rebrickable CDN URL when the
inventory data includes one, otherwise null.
"""

import argparse
import csv
import io
import json
import sqlite3
import zipfile
from collections import defaultdict
from pathlib import Path

import requests

BASE_URL = "https://cdn.rebrickable.com/media/downloads/"
FILES = [
    "themes.csv.zip",
    "colors.csv.zip",
    "part_categories.csv.zip",
    "parts.csv.zip",
    "part_relationships.csv.zip",
    "elements.csv.zip",
    "sets.csv.zip",
    "minifigs.csv.zip",
    "inventories.csv.zip",
    "inventory_parts.csv.zip",
    "inventory_sets.csv.zip",
    "inventory_minifigs.csv.zip",
]

# Rebrickable adds columns over time (for example colors.num_parts and
# elements.design_id). Only columns that exist on the SQLite table are loaded.
TABLES = {
    "themes.csv.zip": "themes",
    "colors.csv.zip": "colors",
    "part_categories.csv.zip": "part_categories",
    "parts.csv.zip": "parts",
    "part_relationships.csv.zip": "part_relationships",
    "elements.csv.zip": "elements",
    "sets.csv.zip": "sets",
    "minifigs.csv.zip": "minifigs",
    "inventories.csv.zip": "inventories",
    "inventory_parts.csv.zip": "inventory_parts",
    "inventory_sets.csv.zip": "inventory_sets",
    "inventory_minifigs.csv.zip": "inventory_minifigs",
}

DB_PATH = Path("catalog.db")
DEFAULT_PARTS_JSON = Path("docs/parts.json")

# Common solid colors first, so a capped list still shows the colors people search for.
PREFERRED_COLOR_IDS = [
    15,  # White
    0,   # Black
    71,  # Light Bluish Gray
    72,  # Dark Bluish Gray
    4,   # Red
    1,   # Blue
    14,  # Yellow
    2,   # Green
    19,  # Tan
    28,  # Dark Tan
    70,  # Reddish Brown
    25,  # Orange
    6,   # Brown
    7,   # Light Gray
    8,   # Dark Gray
    3,   # Dark Turquoise
    27,  # Lime
    22,  # Purple
    5,   # Dark Pink
    13,  # Pink
]
PREFERRED_RANK = {color_id: index for index, color_id in enumerate(PREFERRED_COLOR_IDS)}
MAX_COLORS_PER_PART = 8
INSERT_BATCH = 5000
# Shared by essentially every inventory image. Stored once in meta when every URL matches.
IMAGE_PREFIX = "https://cdn.rebrickable.com/media/"


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--sample",
        type=int,
        default=0,
        metavar="N",
        help="Write only N parts and set meta.sample=true. Use this when a full export is not possible.",
    )
    parser.add_argument(
        "--parts-json",
        type=Path,
        default=DEFAULT_PARTS_JSON,
        help="Where to write the viewer export (default: docs/parts.json)",
    )
    return parser.parse_args()


def download_zip(filename: str) -> bytes:
    url = BASE_URL + filename
    print(f"Downloading {filename}...")
    resp = requests.get(url, timeout=300)
    resp.raise_for_status()
    return resp.content


def table_columns(conn: sqlite3.Connection, table: str) -> list[str]:
    return [row[1] for row in conn.execute(f"PRAGMA table_info({table})")]


def load_csv(conn: sqlite3.Connection, filename: str, table: str):
    allowed = set(table_columns(conn, table))
    raw_zip = download_zip(filename)
    csv_name = filename.replace(".zip", "")
    inserted = 0
    with zipfile.ZipFile(io.BytesIO(raw_zip)) as zf:
        with zf.open(csv_name) as raw:
            reader = csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8", newline=""))
            fieldnames = reader.fieldnames or []
            cols = [col for col in fieldnames if col in allowed]
            skipped = [col for col in fieldnames if col not in allowed]
            if skipped:
                print(f"  Ignoring columns not in {table}: {', '.join(skipped)}")
            if not cols:
                print(f"  No matching columns for {table}; skipped")
                return
            placeholders = ",".join("?" * len(cols))
            sql = f"INSERT OR REPLACE INTO {table} ({','.join(cols)}) VALUES ({placeholders})"
            batch = []
            for row in reader:
                batch.append([row.get(col) for col in cols])
                if len(batch) >= INSERT_BATCH:
                    conn.executemany(sql, batch)
                    inserted += len(batch)
                    batch.clear()
                    if inserted % 200000 == 0:
                        print(f"  ...{inserted} rows into {table}")
            if batch:
                conn.executemany(sql, batch)
                inserted += len(batch)
    conn.commit()
    print(f"  Inserted {inserted} rows into {table}")


def create_tables(conn: sqlite3.Connection):
    conn.executescript("""
    DROP TABLE IF EXISTS themes;
    DROP TABLE IF EXISTS colors;
    DROP TABLE IF EXISTS part_categories;
    DROP TABLE IF EXISTS parts;
    DROP TABLE IF EXISTS part_relationships;
    DROP TABLE IF EXISTS elements;
    DROP TABLE IF EXISTS sets;
    DROP TABLE IF EXISTS minifigs;
    DROP TABLE IF EXISTS inventories;
    DROP TABLE IF EXISTS inventory_parts;
    DROP TABLE IF EXISTS inventory_sets;
    DROP TABLE IF EXISTS inventory_minifigs;

    CREATE TABLE themes (
        id INTEGER PRIMARY KEY,
        name TEXT,
        parent_id INTEGER
    );

    CREATE TABLE colors (
        id INTEGER PRIMARY KEY,
        name TEXT,
        rgb TEXT,
        is_trans INTEGER
    );

    CREATE TABLE part_categories (
        id INTEGER PRIMARY KEY,
        name TEXT
    );

    CREATE TABLE parts (
        part_num TEXT PRIMARY KEY,
        name TEXT,
        part_cat_id INTEGER,
        part_material TEXT
    );

    CREATE TABLE part_relationships (
        rel_type TEXT,
        child_part_num TEXT,
        parent_part_num TEXT
    );

    CREATE TABLE elements (
        element_id TEXT PRIMARY KEY,
        part_num TEXT,
        color_id INTEGER
    );

    CREATE TABLE sets (
        set_num TEXT PRIMARY KEY,
        name TEXT,
        year INTEGER,
        theme_id INTEGER,
        num_parts INTEGER,
        img_url TEXT
    );

    CREATE TABLE minifigs (
        fig_num TEXT PRIMARY KEY,
        name TEXT,
        num_parts INTEGER,
        img_url TEXT
    );

    CREATE TABLE inventories (
        id INTEGER PRIMARY KEY,
        version INTEGER,
        set_num TEXT
    );

    CREATE TABLE inventory_parts (
        inventory_id INTEGER,
        part_num TEXT,
        color_id INTEGER,
        quantity INTEGER,
        is_spare INTEGER,
        img_url TEXT
    );

    CREATE TABLE inventory_sets (
        inventory_id INTEGER,
        set_num TEXT,
        quantity INTEGER
    );

    CREATE TABLE inventory_minifigs (
        inventory_id INTEGER,
        fig_num TEXT,
        quantity INTEGER
    );
    """)
    conn.commit()


def create_views(conn: sqlite3.Connection):
    conn.executescript("""
    DROP VIEW IF EXISTS part_with_image;
    CREATE VIEW part_with_image AS
    SELECT DISTINCT
        ip.part_num,
        p.name AS part_name,
        pc.name AS category,
        ip.color_id,
        c.name AS color_name,
        ip.img_url,
        e.element_id
    FROM inventory_parts ip
    JOIN parts p ON p.part_num = ip.part_num
    LEFT JOIN part_categories pc ON pc.id = p.part_cat_id
    LEFT JOIN colors c ON c.id = ip.color_id
    LEFT JOIN elements e ON e.part_num = ip.part_num AND e.color_id = ip.color_id
    WHERE ip.img_url IS NOT NULL AND ip.img_url != '';

    DROP VIEW IF EXISTS set_inventory;
    CREATE VIEW set_inventory AS
    SELECT
        s.set_num,
        s.name AS set_name,
        s.year,
        ip.part_num,
        p.name AS part_name,
        ip.color_id,
        c.name AS color_name,
        ip.quantity,
        ip.is_spare,
        ip.img_url
    FROM sets s
    JOIN inventories i ON i.set_num = s.set_num
    JOIN inventory_parts ip ON ip.inventory_id = i.id
    JOIN parts p ON p.part_num = ip.part_num
    LEFT JOIN colors c ON c.id = ip.color_id;
    """)
    conn.commit()
    print("Created helpful views: part_with_image, set_inventory")


def parse_int(value):
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def is_transparent(value) -> bool:
    return str(value).strip().lower() in {"true", "1", "t", "yes"}


def color_sort_key(color_id: int, transparent_ids: set[int]) -> tuple:
    if color_id in PREFERRED_RANK:
        return (0, PREFERRED_RANK[color_id])
    transparent = 1 if color_id in transparent_ids else 0
    return (1, transparent, color_id if color_id >= 0 else 100000)


def select_color_ids(color_ids: set[int], image_color_id, transparent_ids: set[int]) -> list[int]:
    ranked = sorted(color_ids, key=lambda color_id: color_sort_key(color_id, transparent_ids))
    chosen = ranked[:MAX_COLORS_PER_PART]
    if (
        image_color_id is not None
        and image_color_id in color_ids
        and image_color_id not in chosen
    ):
        if len(chosen) < MAX_COLORS_PER_PART:
            chosen.append(image_color_id)
        elif chosen:
            chosen[-1] = image_color_id
    return chosen


def select_sample(records: list[dict], sample_limit: int) -> list[dict]:
    """Spread a preview across categories, preferring parts that have a photo."""
    with_image = [record for record in records if record["img_url"]]
    if len(with_image) >= sample_limit:
        pool = with_image
    else:
        seen = {record["part_num"] for record in with_image}
        pool = with_image + [record for record in records if record["part_num"] not in seen]
    by_category = defaultdict(list)
    for record in pool:
        by_category[record["category_index"]].append(record)
    for rows in by_category.values():
        rows.sort(key=lambda record: record["part_num"])
    category_keys = sorted(by_category, key=lambda key: (key is None, key if key is not None else -1))
    chosen = []
    while len(chosen) < sample_limit and any(by_category.values()):
        for key in category_keys:
            bucket = by_category[key]
            if not bucket:
                continue
            chosen.append(bucket.pop(0))
            if len(chosen) >= sample_limit:
                break
    chosen.sort(key=lambda record: record["part_num"])
    return chosen


def export_parts_json(conn: sqlite3.Connection, dest: Path, sample_limit: int = 0):
    """Build the viewer file from the database this script just loaded."""
    print("Exporting parts JSON...")
    categories_rows = conn.execute(
        "SELECT id, name FROM part_categories ORDER BY id"
    ).fetchall()
    categories = [(parse_int(row[0]), row[1] or "Uncategorized") for row in categories_rows]
    categories.sort(key=lambda item: (item[0] is None, item[0] if item[0] is not None else 0))
    category_names = [name for _, name in categories]
    category_index = {cat_id: index for index, (cat_id, _) in enumerate(categories) if cat_id is not None}

    color_rows = conn.execute("SELECT id, name, rgb, is_trans FROM colors").fetchall()
    colors_by_id = {}
    transparent_ids = set()
    for color_id_raw, name, rgb, trans in color_rows:
        color_id = parse_int(color_id_raw)
        if color_id is None:
            continue
        colors_by_id[color_id] = (name or f"Color {color_id}", (rgb or "").strip())
        if is_transparent(trans):
            transparent_ids.add(color_id)

    part_rows = conn.execute(
        "SELECT part_num, name, part_cat_id FROM parts"
    ).fetchall()
    parts = {}
    for part_num, name, part_cat_id in part_rows:
        if not part_num:
            continue
        cat_id = parse_int(part_cat_id)
        parts[part_num] = {
            "name": name or "",
            "category_index": category_index.get(cat_id),
        }

    part_colors: dict[str, set[int]] = defaultdict(set)
    for part_num, color_id_raw in conn.execute("SELECT part_num, color_id FROM elements"):
        color_id = parse_int(color_id_raw)
        if part_num in parts and color_id is not None:
            part_colors[part_num].add(color_id)

    # rank, color_id, url. Inventory colors fill in parts that have no element row
    # and any extra colors a part is actually sold or packed in.
    best_image: dict[str, tuple] = {}
    scanned = 0
    for part_num, color_id_raw, img_url in conn.execute(
        "SELECT part_num, color_id, img_url FROM inventory_parts"
    ):
        scanned += 1
        if part_num not in parts:
            continue
        color_id = parse_int(color_id_raw)
        if color_id is not None:
            part_colors[part_num].add(color_id)
        url = (img_url or "").strip()
        if not url:
            continue
        rank = (
            color_sort_key(color_id, transparent_ids)
            if color_id is not None
            else (9, 9, 999999)
        )
        current = best_image.get(part_num)
        if current is None or rank < current[0]:
            best_image[part_num] = (rank, color_id, url)
        if scanned % 500000 == 0:
            print(f"  ...scanned {scanned} inventory rows")
    print(f"  Scanned {scanned} inventory rows; {len(best_image)} parts have an image URL")

    used_color_ids = set()
    records = []
    for part_num, info in parts.items():
        image = best_image.get(part_num)
        image_color_id = image[1] if image else None
        img_url = image[2] if image else None
        known = part_colors.get(part_num, set())
        chosen = select_color_ids(known, image_color_id, transparent_ids)
        used_color_ids.update(chosen)
        records.append({
            "part_num": part_num,
            "name": info["name"],
            "category_index": info["category_index"],
            "img_url": img_url,
            "color_ids": chosen,
            "color_count": len(known),
        })

    total_parts = len(records)
    sample = bool(sample_limit) and sample_limit < total_parts
    if sample:
        records = select_sample(records, sample_limit)
        used_color_ids = set()
        for record in records:
            used_color_ids.update(record["color_ids"])
        print(f"  Sample mode: exported {len(records)} of {total_parts} parts")

    # Keep color indexes dense and stable.
    ordered_color_ids = sorted(used_color_ids, key=lambda color_id: (color_id < 0, color_id))
    color_lookup = {color_id: index for index, color_id in enumerate(ordered_color_ids)}
    color_table = []
    for color_id in ordered_color_ids:
        name, rgb = colors_by_id.get(color_id, (f"Color {color_id}", ""))
        color_table.append([name, rgb])

    use_prefix = all(
        (record["img_url"] or "").startswith(IMAGE_PREFIX)
        for record in records
        if record["img_url"]
    )
    image_prefix = IMAGE_PREFIX if use_prefix else ""

    part_rows_out = []
    for record in sorted(records, key=lambda item: item["part_num"]):
        img_url = record["img_url"]
        if img_url and use_prefix:
            img_url = img_url[len(IMAGE_PREFIX):]
        part_rows_out.append([
            record["part_num"],
            record["name"],
            record["category_index"],
            img_url,
            [color_lookup[color_id] for color_id in record["color_ids"]],
            record["color_count"],
        ])

    if sample:
        note = (
            f"SAMPLE DATA: {len(part_rows_out)} of {total_parts} parts, generated by "
            "scripts/build_db.py --sample. This is not the full Rebrickable catalog. "
            "Regenerate the full file with: python scripts/build_db.py"
        )
    else:
        note = (
            "Full unique-part export from the Rebrickable CSV downloads. "
            "Regenerate with: python scripts/build_db.py"
        )

    payload = {
        "meta": {
            "sample": sample,
            "note": note,
            "unofficial": True,
            "source": "Rebrickable",
            "source_url": "https://rebrickable.com",
            "attribution": (
                "Data from Rebrickable (https://rebrickable.com). "
                "Used under their terms with attribution."
            ),
            "disclaimer": (
                "Unofficial project. LEGO is a trademark of the LEGO Group, "
                "which does not sponsor, authorize, or endorse this site."
            ),
            "part_count": len(part_rows_out),
            "total_parts_in_source": total_parts,
            "parts_with_images": sum(1 for row in part_rows_out if row[3]),
            "colors_per_part_cap": MAX_COLORS_PER_PART,
            "parts_columns": [
                "part_num",
                "name",
                "category_index",
                "img_url",
                "color_indexes",
                "color_count",
            ],
            "colors_columns": ["name", "rgb"],
            "image_prefix": image_prefix,
            "generated_by": "scripts/build_db.py",
        },
        "categories": category_names,
        "colors": color_table,
        "parts": part_rows_out,
    }

    dest.parent.mkdir(parents=True, exist_ok=True)
    temporary = dest.with_suffix(dest.suffix + ".tmp")
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    temporary.write_bytes(encoded)
    temporary.replace(dest)
    print(
        f"Wrote {dest} ({len(encoded) / 1_000_000:.2f} MB, "
        f"{len(part_rows_out)} parts, sample={sample})"
    )
    return dest, len(encoded), payload["meta"]


def main():
    args = parse_args()
    if DB_PATH.exists():
        DB_PATH.unlink()

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA journal_mode=OFF")
    conn.execute("PRAGMA synchronous=OFF")
    conn.execute("PRAGMA temp_store=MEMORY")
    conn.execute("PRAGMA cache_size=-131072")  # 128 MiB
    create_tables(conn)

    for zipname, table in TABLES.items():
        try:
            load_csv(conn, zipname, table)
        except Exception as exc:
            print(f"Warning: failed to process {zipname}: {exc}")

    part_count = conn.execute("SELECT COUNT(*) FROM parts").fetchone()[0]
    if part_count == 0:
        conn.close()
        raise SystemExit("No parts were loaded; docs/parts.json was not written.")

    create_views(conn)
    export_parts_json(conn, args.parts_json, sample_limit=args.sample)
    conn.close()
    print(f"\nDone! Database written to {DB_PATH.resolve()}")
    print("Example: sqlite3 catalog.db \"SELECT * FROM part_with_image WHERE part_num='3001' LIMIT 3;\"")


if __name__ == "__main__":
    main()
