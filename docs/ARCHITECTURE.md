# ImagiDraft architecture

ImagiDraft is a family app. A grown-up account holder and their kids describe a "dream" brick set; ImagiDraft designs it from real catalog parts, prices it, and hands the parts list to a seller (BrickLink first, then Brick Owl and LEGO Pick a Brick). The family pays the seller. ImagiDraft does not hold stock or take payment.

This document covers the design-AI proof of concept on the `claude/design-ai-poc` branch: the layers, the design file that web and iOS clients read, and the decisions still open.

## The six steps and who does the work

| Step | What the family sees | Where it runs |
|---|---|---|
| 1 Describe | Text, optional drawing or photo | Client |
| 2 Preview | A quick draft of the real model in seconds | Server: design loop in `draft` mode (low effort, few tool calls) |
| 3 Design | The full detailed model in 3D | Server: design loop in `full` mode (high effort, renders and self-critique) |
| 4 Price | Live prices, budget meter, "Make it fit my budget" | Server: price check, optimizer, seller quotes |
| 5 Order | Prefilled list sent to the seller | Server: seller adapter (handoff) |
| 6 Build | Step-by-step 3D instructions, PDF manual, AR on iOS | Client renders the design file; server generates the steps |

Heavy work (AI loop, geometry, validation, step ordering, pricing) runs on the server. Clients only render a design file and step through it.

## Repository layout

```
packages/parts     parts library v1 (151 parts) + import scripts
packages/engine    grid, connection model, checks, macros, optimizer, instructions, exporters
packages/render    three.js scene builder + headless renderer (Playwright Chromium)
apps/designer      design tools for Claude, the tool loop, CLI, eval set and scorer, offline demo
apps/web           (later) web app; reuses packages/render in the browser
apps/server        (later) HTTP API around apps/designer
ios/               (later, built by the iOS agent) SwiftUI + RealityKit client
builder/, docs/    the existing static builder and the GitHub Pages catalog (unchanged)
```

TypeScript, npm workspaces, ESM. Run with `npx tsx`; no build step yet. `npm test` runs 32 unit tests with no API calls.

## Layer 1: parts library ("design palette")

`packages/parts/src/library.ts` defines each part once, at rotation 0:

- `size` {w, d, h}: footprint in studs (x, z) and height in plates
- `cells`: occupied unit cells (stud x stud x plate) for collisions
- `studs` and `sockets`: connector centres on top and bottom surfaces
- `slot` / `insert`: frames (windows, door frame) and the glass or door that fits them
- `render`: how to draw it (box cells, slope profile, arch, frame, cylinder, cone, dome, glass, door, plant, bar)
- `tags` and a short `note` for the designer AI
- colors known from Rebrickable, and an estimated price

Families in v1: bricks (incl. tall bricks and corner), plates, tiles (incl. round, grille, handle), 45°/33°/18°/75° slopes, cheese slopes, ridge pieces, hip corners, inverted slopes, curved slopes, 7 arches, round bricks/plates, cones, dome, dish, macaroni, windows 1x2x2 / 1x2x3 / 1x4x3 with glass, door frame 1x4x6 with door, panels, fences, wedge plates, brackets, masonry/log/groove/grille bricks, jumpers, antenna, plants, baseplates 16 and 32.

Sources and licences:

- Part numbers and names come from the Rebrickable export in `docs/parts.json`. Color availability comes from Rebrickable's `inventory_parts` download (`scripts/import-rebrickable.ts --inventory`): every palette color each part appeared in, in any official set, with how many sets used it. The color check warns when a design uses a part/color pair that never appeared in a set, and the roof macro only picks slopes and ridge pieces that exist in the chosen color.
- Geometry is hand-entered and checked against the official LDraw library (CC BY 4.0) by `scripts/import-ldraw.ts`. It downloads each part and its subfiles (cached, paced for the server's rate limit), finds the top studs, measures the body, and finds the rotation and origin offset that map the LDraw part onto ImagiDraft's frame. Results are in `packages/parts/data/ldraw-check.json`: 136 of 151 parts match exactly (studs, footprint, orientation). The rest are known approximations: the glass and door inserts are thin panes inside our frame-sized cells, bracket side plates are not modelled, the bush and pine tree shapes are rough, the 2x2 curved brick with two studs (30165) differs, and window frames are front/back symmetric. That check found and fixed 15 hand-entry errors (stud counts and positions on the 33° 3x6 slope, four wedge plates, the 3x3 cut-corner plate, macaroni brick, 1x4 window and door frames, panel, hip and valley corners, windscreen, curved top brick, a curved slope's height).
- Curved and angled surfaces are still approximated at the cell level for collisions. Sockets (anti-studs) are hand-entered: LDraw has no explicit anti-stud data.
- Prices are size-based estimates labelled `estimate` everywhere. They are placeholders for the BrickLink price guide.

Growing to 300-800 parts means adding rows to `library.ts` (or generating them from LDraw) and re-running `npm run parts:build`, which writes `packages/parts/data/parts-v1.json` for clients.

### Themes and part search

At the start of a session the family picks a theme from a dropdown: City, Knights & Castles, Space, Homes & Village, Race Cars, Trains, Pirates, Ninjas & Dragons (or none). Themes are defined in `packages/parts/src/themes.ts` and measured from real sets by `scripts/import-themes.ts`. For every theme it scores each part by how common and how typical it is in that theme's sets (share of sets using it x log of its lift over all sets), and lists the theme's main colors. Results are in `data/themes.json`, including the most typical parts that are *not* in the library yet: the shopping list for growing it.

The theme steers the designer in two ways:

- a second system block (after the main prompt, with its own cache breakpoint, so the main prompt's cache is shared by every theme) with the theme's design guidance, its real color mix and the palette parts most typical of it;
- `find_parts`, a search tool over the library and a small recipe library (`src/recipes.ts`: jet engines, cockpits, wings, battlements, awnings, garages...). It ranks parts by keyword relevance (BM25 over names, tags, notes and a table of what parts are used for) blended with theme fit, how many official sets use the part, and whether it was made in the requested color. It runs in memory on our server; no external search or embedding service. With search in place, the library can grow to hundreds of parts while the prompt keeps a fixed size.

Clients get the theme list (id, label, description, 6 swatch colors) in `parts-v1.json` under `themes`, and send the chosen id with the design request; it is stored in the design file as `theme`.

## Layer 2: design tools and the Claude loop

Claude is the set designer; the engine is the engineer. Claude never writes thousands of coordinates. It writes a short brief, then calls tools:

| Tool | What it does |
|---|---|
| `set_base` | 16 or 32 baseplate, or none (vehicles) |
| `build_room` | 4 walls with interlocking corners, running bond, openings per side |
| `build_wall` | one straight wall with openings |
| `add_window`, `add_door` | cut a frame + glass/door into an existing wall and re-fit the bricks around it |
| `add_roof` | stepped 45° gable or hip roof from real slopes, corners and ridge pieces; flat plate roof |
| `build_tower` | round tower from round bricks (radius 1-2) or a brick ring (3-8) with a cap |
| `fill_box` | floors, platforms and solid blocks from bricks, plates or tiles |
| `paint_layers` | free-form sculpting from per-layer character grids (vehicles, animals) |
| `place_parts` | details, one collision-checked part at a time |
| `find_parts` | search parts and building recipes by need ("engine", "cockpit"), ranked by relevance, theme fit, popularity and color |
| `remove_parts`, `describe_layer` | edit, and a text slice of one layer |
| `check_collisions`, `check_connections`, `check_stability`, `check_price` | the checks |
| `render_views` | a 2x2 grid of rendered views returned as an image, so Claude can critique its model visually |
| `finish_design` | ends the loop; refused once if errors remain |

Openings use real parts: windows and doors are frame + insert, gaps get a lintel brick over them, arches are arch bricks over an opening.

The loop (`apps/designer/src/loop.ts`) is a manual streaming loop on our server with the official Anthropic TypeScript SDK. Every tool is our own geometry code, and we want per-turn logging, usage accounting, images in tool results and hard turn limits.

- Model `claude-opus-5-5`, adaptive thinking.
- Effort per step: `low` for the quick draft (max 8 turns), `high` for the full design (max 40 turns).
- Prompt caching: the system prompt (rules + full palette, ~9k tokens with the tool schemas) is byte-stable and marked for caching; top-level automatic caching covers the growing conversation.
- Tool inputs stream eagerly and every input is validated with zod before it runs.
- Server-side refusal fallback is enabled (`fallbacks: "default"`).
- API key: the designer reads `IMAGIDRAFT_ANTHROPIC_API_KEY` and passes it to the client as `apiKey`; it falls back to `ANTHROPIC_API_KEY` on local machines. Cloud sessions reserve `ANTHROPIC_API_KEY` for Claude Code itself. The key is never logged or committed.
- `ScriptedCaller` replays fixed tool calls through the same loop: used by tests and `npm run demo` (no API key, no cost). The demo renders in `docs/img/demo-*.png` come from hand-written tool calls, not from Claude; they show what the macros and checks produce.

## Layer 3: the engine

### Grid and connection model

- x east and z south in studs; y up in plates (1 brick = 3 plates). Ground (top of the baseplate) is y = 0; the baseplate sits at y = -1.
- A placement is {part, color, x, y, z, rot}. The position is the min corner of the rotated footprint. x and z may be half studs (jumper plates).
- Rotation 0 makes a part's front face +z (south); 90 west; 180 north; 270 east.
- Occupancy is indexed on a half-stud grid, so half-stud offsets collide correctly.
- Two parts connect where a stud of one has the same world position as a socket of the other. Glass and doors connect to a frame at the same position and rotation.

### Checks (`checks.ts`)

- Collisions: overlapping cells, except an insert inside its frame.
- Connections: parts touching no studs (`loose`), groups attached to each other but not to the base (`floating`), glass/doors without a frame.
- Stability: parts held by a single stud, single-stud "hinges" that carry 3+ parts (bridge edges in the connection graph), centre of mass outside the ground footprint for free-standing models, wall seams aligned for 3+ courses, colors a part was never made in.
- Price: total, pieces, lots, most expensive lines, budget comparison.

### Optimizer (`optimize.ts`)

v1 merges plates and tiles into the fewest large pieces per layer and color, and keeps the result only if it adds no errors. Planned passes: brick merging that keeps seams staggered, cheaper in-stock substitutes once seller data exists, and "fit to budget" (shrink the footprint, swap expensive parts, drop the baseplate).

### Instructions (`instructions.ts`)

Bottom-up build order in which every part attaches to something already built; walls and roofs stay grouped; glass and doors follow their frame; steps of up to 8 parts with a camera angle facing the new parts. Sub-assemblies (e.g. building a vehicle separately) are not yet generated.

### Exporters

- Design file (below), `toDesignFile` / `fromDesignFile`
- LDraw `.ldr` with `0 STEP` lines (1 stud = 20 LDU, 1 plate = 8 LDU, -y up). Each part uses its measured LDraw rotation and origin offset (e.g. LDraw slopes face -z, corner parts have their origin on a stud). `packages/engine/scripts/verify-ldraw.ts` exports designs, reads them back with the real LDraw files and compares stud positions: 558 of 560 parts in the four demo designs match (the 2 that differ are bushes, whose shape is approximate).
- BrickLink wanted-list XML and CSV
- PDF manual: still produced by the web client (the prototype uses jsPDF); the server will render step images with `packages/render` later.

The existing voxel/brickify code in `builder/src/lib` is the photo-mosaic path. It still runs in the static builder and is not yet ported into the engine; the port is a thin adapter from its brick list to engine placements.

## Design file for clients (web and native iOS)

Schema: `packages/engine/schema/design-v1.schema.json`. Example output: `runs/demo/*/design.json` after `npm run demo`.

```json
{
  "format": "imagidraft.design",
  "version": 1,
  "id": "d_...",
  "title": "Garden Cottage",
  "description": "...",
  "units": { "stud_mm": 8, "plate_mm": 3.2, "axes": "..." },
  "partsLibrary": { "id": "imagidraft-parts", "version": "1.0.0" },
  "colors": [{ "id": 15, "name": "White", "rgb": "FFFFFF", "ldraw": 15, "bricklink": 1 }],
  "parts": [{ "uid": "p2", "part": "3010", "color": 15, "pos": [4, 0, 4], "rot": 0, "group": "room:north" }],
  "steps": [{ "n": 1, "parts": ["p2", "p3"], "camera": { "azimuth": 35, "elevation": 30 }, "label": "room:north" }],
  "bom": [{ "part": "3010", "bricklinkId": "3010", "name": "Brick 1 x 4", "color": 15, "qty": 40, "unitPriceUsd": 0.09, "priceSource": "estimate" }],
  "bounds": { "min": [0, -1, 0], "max": [32, 39, 32] },
  "stats": { "pieces": 174, "lots": 25, "totalUsd": 33.24, "priceSource": "estimate ..." },
  "checks": { "ok": true, "errors": 0, "warnings": 0 }
}
```

How a client places a part (same math as `packages/render/src/scene.ts`):

1. Look up the part in `parts-v1.json` (ship it in the app bundle; fetch updates by `partsLibrary.version`).
2. Rotated footprint: if `rot` is 90 or 270, swap `w` and `d`.
3. Model-space transform: translate to (`x + w'/2`, `y * 3.2 mm`, `z + d'/2` in studs x 8 mm), then rotate by `-rot` degrees about +y. Build the part's mesh centred on its own footprint centre, with its bottom at 0.
4. For RealityKit: 1 stud = 0.008 m, 1 plate = 0.0032 m, +y up. Our +z (front) is toward the viewer, which matches RealityKit's camera-facing +z.
5. Meshes: v1 clients can draw from `cells`, `studs` and `render` (simple boxes, slope profiles, cylinders). Later we ship per-part USDZ/glTF meshes converted from LDraw, keyed by part id.

Build-along: show parts from steps 1..n-1 normally, the parts of step n dropping into place, and orbit to `camera`.

## Server API (next, `apps/server`)

```
GET  /themes             theme picker list (also in parts-v1.json)
POST /designs            { description, theme?, image?, mode: "draft" | "full", budgetUsd? }  -> 202 { id }
GET  /designs/:id/events  server-sent events: brief, tool progress, preview renders, done
GET  /designs/:id         design file (format above)
POST /designs/:id/fit-budget { budgetUsd }
POST /designs/:id/quote   { seller }  -> live prices per lot
POST /designs/:id/handoff { seller }  -> URL or uploaded wanted list
GET  /parts/v1           parts library JSON
```

Sellers sit behind one interface so a parts warehouse can be added later:

```ts
interface Seller {
  id: "bricklink" | "brickowl" | "lego-pab" | string;
  quote(bom: BomLine[]): Promise<{ lines: Array<{ part: string; color: number; qty: number; unitPrice: number; available: number }>; currency: string }>;
  handoff(bom: BomLine[]): Promise<{ kind: "url" | "file" | "cart"; url?: string; file?: string }>;
}
```

## Cost and the eval

`apps/designer/eval/cases.json` holds 30 set descriptions with the features a child would expect, a piece-count range and a budget. `src/eval/run-eval.ts` designs each one, then scores it (0..1):

- checks 0.25: no errors (warnings cost up to 0.1)
- parts 0.20: share of expected feature families present (windows, doors, slopes, arches, round parts, fences, plants...)
- size 0.15: piece count in range and estimated price within budget
- look 0.40: Claude grades the final render against the description (1..5, low effort, structured output)

Each run writes `metrics.json` (turns, tool calls, renders, input / cache read / cache write / output tokens, dollars, seconds) and the eval writes `summary.md`. `--max-usd` stops the eval when spend reaches a cap.

### First measured runs (2026-12-10)

| run | mode | turns | tool calls | renders | output tokens | cache read | cache write | cost | time | result |
|---|---|---|---|---|---|---|---|---|---|---|
| dog house | draft | 2 | 5 | 0 | 721 | 16k | 17k | $0.10 | 7 s | 55 pieces, 0 errors |
| red fire station with two garage doors | full | 9 | 20 | 2 | 9.3k | 199k | 14k | $0.29 | 90 s | 271 pieces, ~$41, look 4/5, score 0.88 |
| medieval tower with arched windows | full | 11 | 24 | 3 | 9.1k | 248k | 15k | $0.30 | 82 s | 176 pieces, ~$19, look 5/5, score 0.96 |
| small space shuttle | full | 9 | 15 | 2 | 9.3k | 211k | 13k | $0.29 | 90 s | 58 pieces, ~$5, look 3/5, score 0.80 |

A full design costs about $0.30 and takes about 1.5 minutes; grading adds about $0.01. Prompt caching does most of the work: about 90% of input tokens are cache reads. Renders: `docs/img/eval1-*.png`. Weakest area so far: vehicles (the grader wanted engines, cockpit windows and a delta wing).

Second run, same three cases with themes (City, Knights, Space), `find_parts` and side studs in renders (`docs/img/eval2-*.png`): look grades 4/4/4 (first run 4/5/3), scores 0.84/0.86/0.90, $0.35-0.44 and 100-135 s per design. The theme guidance shows (white roller doors and a hose tower; banners and a flag; red engine nozzles), but Claude called `find_parts` at most once per design: with the whole palette already in the prompt, search adds little. One sample per case is also too few to separate real changes from grading noise.

## Open decisions

1. **BrickLink API terms for brokered ordering.** The BrickLink API is for sellers managing their own store; a third party building carts or orders for buyers may need their approval. The safe first version is a prefilled wanted list the family uploads, or an XML download. Brick Owl has a buyer-side wishlist API; LEGO Pick a Brick has no public API.
2. **In-app checkout or prefilled handoff.** Handoff keeps ImagiDraft out of payments and seller disputes. In-app checkout needs seller agreements and a payments partner.
3. **Cost per design and app pricing.** Depends on the measured cost of draft and full runs; it decides whether designs are metered (credits), capped per month, or bundled in a subscription.
4. **LDraw licence and connection data.** LDraw parts are CC BY 4.0 (attribution needed in the app). Studs, sizes and orientation are now checked from LDraw automatically. Anti-studs, clips, bars and side studs need a connection layer (LDCad's snap metadata is the best source; check its licence) or hand data for the 300-800 parts we keep. The LDraw site rate-limits; a full-library import should use their complete.zip (137 MB) instead of per-file downloads.
5. **Parts gaps.** No garage-door part yet (garages are open gaps with lintels), no SNOT connections (brackets store side studs but the engine does not connect them), no hinges, wheels or clips.
6. **BrickLink ids.** v1 assumes the Rebrickable id equals the BrickLink id. Some differ (e.g. suffix letters); import the mapping from Rebrickable's part relationships before ordering.
7. **Real prices and stock.** The price guide needs BrickLink API credentials and caching rules from their terms.
8. **Reference drawings and photos.** The loop accepts text today. Images can go into the first user message as image blocks; photo-mosaic designs go through the brickify path.
