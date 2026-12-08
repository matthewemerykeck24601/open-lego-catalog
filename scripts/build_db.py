#!/usr/bin/env python3
"""
Build a local SQLite database from the latest Rebrickable LEGO catalog CSVs.

Usage:
    python scripts/build_db.py

Produces: catalog.db (in the current working directory)

Requires: Python 3.9+, requests
"""

import csv
import io
import os
import sqlite3
import zipfile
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

DB_PATH = Path("catalog.db")


def download_and_extract(filename: str) -> list[dict]:
    url = BASE_URL + filename
    print(f"Downloading {filename}...")
    resp = requests.get(url, timeout=120)
    resp.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
        csv_name = filename.replace(".zip", "")
        with zf.open(csv_name) as f:
            text = io.TextIOWrapper(f, encoding="utf-8")
            reader = csv.DictReader(text)
            return list(reader)


def create_tables(conn: sqlite3.Connection):
    c = conn.cursor()
    c.executescript("""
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


def insert_rows(conn: sqlite3.Connection, table: str, rows: list[dict]):
    if not rows:
        return
    cols = list(rows[0].keys())
    placeholders = ",".join("?" * len(cols))
    sql = f"INSERT OR REPLACE INTO {table} ({','.join(cols)}) VALUES ({placeholders})"
    c = conn.cursor()
    c.executemany(sql, [[row.get(col) for col in cols] for row in rows])
    conn.commit()
    print(f"  Inserted {len(rows)} rows into {table}")


def create_views(conn: sqlite3.Connection):
    c = conn.cursor()
    c.executescript("""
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


def main():
    if DB_PATH.exists():
        DB_PATH.unlink()

    conn = sqlite3.connect(DB_PATH)
    create_tables(conn)

    mapping = {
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

    for zipname, table in mapping.items():
        try:
            rows = download_and_extract(zipname)
            insert_rows(conn, table, rows)
        except Exception as e:
            print(f"Warning: failed to process {zipname}: {e}")

    create_views(conn)
    conn.close()
    print(f"\nDone! Database written to {DB_PATH.resolve()}")
    print("Example: sqlite3 catalog.db \"SELECT * FROM part_with_image WHERE part_num='3001' LIMIT 3;\"")


if __name__ == "__main__":
    main()
