# Open LEGO Catalog

An open-source, lightweight catalog of official LEGO parts, sets, colors, and inventories.

Built from the freely available [Rebrickable](https://rebrickable.com) CSV downloads. Includes part numbers, names/descriptions, categories, and pre-computed thumbnail image URLs (hotlinked from Rebrickable's CDN — images are not hosted in this repo).

**This project is unofficial and not affiliated with, endorsed by, or sponsored by The LEGO Group.** LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this project.

## Attribution

All catalog data is provided by Rebrickable and is free for any use (including commercial) with attribution:

> Data from [Rebrickable](https://rebrickable.com). Used with permission under their terms. Please credit Rebrickable when redistributing or using this data.

## What's included

- Python script to download the latest CSVs and build a local SQLite database (`scripts/build_db.py`)
- Useful views for querying parts with images, set inventories, etc.
- GitHub Action that periodically rebuilds and publishes a fresh SQLite database as a release asset
- Basic searchable web viewer in `docs/` (sample data for now; full JSON export planned)
- Example queries

The SQLite database is not committed to the repo (it can be large). Download the latest release asset or run the build script yourself.

## Web Viewer

A simple searchable demo lives in `docs/index.html`. To publish it:

1. Go to the repo Settings → Pages
2. Source: Deploy from a branch → `main` / `/docs`
3. Save

Once live it will be at: https://matthewemerykeck24601.github.io/open-lego-catalog/

The imagination builder is a separate static app in `builder/`. GitHub Actions (`.github/workflows/pages.yml`) publishes the catalog at `/` and the builder at `/builder/`. In the repo Settings → Pages, set the source to **GitHub Actions** (not “Deploy from a branch”).

Builder: https://matthewemerykeck24601.github.io/open-lego-catalog/builder/

(The catalog viewer currently uses sample parts; next step is exporting a full parts JSON from the build script. The builder ships its own small validated subset.)

## Quick start

```bash
# Requires Python 3.9+ and requests
pip install -r requirements.txt
python scripts/build_db.py
# Produces catalog.db in the current directory
```

Then query with any SQLite client:

```sql
-- Find a part by number with its best available image URL
SELECT * FROM part_with_image WHERE part_num = '3001' LIMIT 5;

-- Parts in a specific set
SELECT * FROM set_inventory WHERE set_num = '10255-1' LIMIT 20;
```

## Schema notes

The database mirrors Rebrickable's structure (parts, colors, sets, inventories, inventory_parts, etc.) plus helpful views. The `img_url` column in inventory data provides the most reliable part+color image URLs.

## License

Code: MIT  
Data: Rebrickable's terms (free with attribution). See their downloads page for details.

Contributions welcome!
