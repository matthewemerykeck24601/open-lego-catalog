# ImagiDraft

Imagine it. Draft it. Build it.

An open-source, lightweight catalog of parts, colors, and set inventories compatible with LEGO® bricks.

Built from the freely available [Rebrickable](https://rebrickable.com) CSV downloads. Includes part numbers, names/descriptions, categories, and pre-computed thumbnail image URLs (hotlinked from Rebrickable's CDN — images are not hosted in this repo).

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this site. ImagiDraft is an independent, unofficial project.

## Design AI (proof of concept)

The `claude/design-ai-poc` branch adds a TypeScript workspace for the next ImagiDraft: Claude designs a set through tools, and a deterministic engine turns those calls into real, connected parts and checks them. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
npm install
npm test                      # engine and tool tests, no API calls
npm run demo                  # scripted designs through the real loop, writes runs/demo/*
npm run design -- "red fire station with two garage doors" --mode full --budget 55   # needs IMAGIDRAFT_ANTHROPIC_API_KEY (or ANTHROPIC_API_KEY locally)
npm run eval -- --limit 3 --max-usd 5                                                  # needs IMAGIDRAFT_ANTHROPIC_API_KEY (or ANTHROPIC_API_KEY locally)
```

## Attribution

All catalog data is provided by [Rebrickable](https://rebrickable.com) and is used under their terms, with attribution:

> Data from [Rebrickable](https://rebrickable.com). Used under their terms. Please credit Rebrickable when redistributing or using this data.

## What's included

- Python script to download the latest CSVs and build a local SQLite database (`scripts/build_db.py`)
- Useful views for querying parts with images, set inventories, etc.
- GitHub Action that periodically rebuilds the catalog and publishes `catalog.db` and `parts.json` as release assets
- Searchable static web viewer in `docs/` (no site build step)
- Compact `docs/parts.json` export: one row per part, with category, up to 8 colors, and a Rebrickable image URL when the inventory data has one
- Example queries

The SQLite database is not committed to the repo (it can be large). Download the latest release asset or run the build script yourself. `docs/parts.json` is committed so GitHub Pages can serve it.

## Web viewer

The viewer is plain HTML and JavaScript in `docs/index.html`. It fetches `docs/parts.json` and searches in the browser by part number, name, and category, with an optional color filter. Thumbnails are lazy-loaded from Rebrickable. If a photo is missing, the card keeps a placeholder.

One GitHub Actions workflow, `.github/workflows/pages.yml`, publishes the site. In the repo Settings → Pages, set the source to **GitHub Actions** (not “Deploy from a branch”). That workflow copies `docs/` to the site root and `builder/` to `/builder/`. There is no second Pages workflow. The weekly catalog workflow only rebuilds the database and release assets; it does not deploy the site.

- Catalog: https://matthewemerykeck24601.github.io/open-lego-catalog/
- Builder: https://matthewemerykeck24601.github.io/open-lego-catalog/builder/

`docs/.nojekyll` is included in that copy. The page itself has no build step. `parts.json` is fetched as `/parts.json`.

`scripts/build_db.py` writes both `catalog.db` and `docs/parts.json`. The JSON uses short array rows (see `meta.parts_columns` in the file) and stores image paths relative to `meta.image_prefix` when every URL shares that prefix. Each part keeps at most 8 colors (`meta.colors_per_part_cap`); `color_count` is the full number before that cap. `meta.sample` is `false` for a full export.

The `docs/parts.json` in this repo is a **full export, not a sample**: 65,058 parts, 8.5 MB (about 57,769 of them include a Rebrickable image URL). Re-running the script replaces it and prints the new size.

Regenerate from the latest Rebrickable downloads:

```bash
pip install -r requirements.txt
python scripts/build_db.py
```

That refreshes `catalog.db` and overwrites `docs/parts.json`. Commit `docs/parts.json` to update the site. The script prints the part count and the file size.

A smaller preview, clearly marked `meta.sample: true` inside the file, uses the same export path:

```bash
python scripts/build_db.py --sample 400
```

To open the catalog viewer locally, serve the folder (a `file://` page cannot fetch the JSON):

```bash
python -m http.server --directory docs 8000
```

That server does not include the builder. To preview the same layout Pages uses (catalog at `/`, builder at `/builder/`), see `builder/README.md`. The builder validates bricks against its own small parts subset in `builder/data/catalog.json`, not against the full `docs/parts.json`.

## Quick start

```bash
# Requires Python 3.9+ and requests
pip install -r requirements.txt
python scripts/build_db.py
# Produces catalog.db and docs/parts.json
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
