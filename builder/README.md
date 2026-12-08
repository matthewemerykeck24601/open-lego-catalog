# ImagiDraft builder

Imagine it. Draft it. Build it.

Type an idea, or try the bundled example, and get a small brick model: a 3D view, a parts list, a BrickLink wanted list, and an LDraw file.

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this site. ImagiDraft is an independent, unofficial project. Part numbers, names, colors, and element ids in `data/catalog.json` come from [Rebrickable](https://rebrickable.com) (free to use with attribution).

The page is static. It can run from a local web server or from GitHub Pages. API keys, the daily counter, the Pro test switch, and a waitlist email stay in the browser (`localStorage`). Nothing in this folder is a payment backend.

## UX

The first screen is for a child.

- One question: “What do you want to build?”
- One big button: “Build my brick model”
- Idea chips (rocket, dragon, house, race car, castle, dinosaur) that build immediately
- “Try an example” which needs no key and always finishes
- Progress in three words: Imagine, Shape, Build
- A big result: spin the model, then “Get my parts list”
- Layer-by-layer top views

Words like voxel, mesh, and LDraw stay off that first path. File types are named in the collapsed piece-number section.

**Advanced — for grown-ups and collectors** is collapsed. It holds the optional keys and the Collector controls (size, detail, color era, bricks vs plates, a set number, the sharper 3D model). Those controls are visible. Without Pro they are locked and a build uses the free limits. See Monetization below.

Slopes and curved parts are not placed. The note in Advanced says so. Every placed part is a rectangular brick or plate whose id is in the catalog subset.

Set number is a label printed on the LDraw file (`0 COMMENT Recreation reference`). The builder does not load official instructions and does not claim to match a retired set. It builds from the description.

## Run it locally

From the repo root, use the same layout GitHub Pages uses:

```bash
mkdir -p /tmp/lego-site/builder
cp -a docs/. /tmp/lego-site/
cp builder/index.html builder/README.md /tmp/lego-site/builder/
cp -a builder/css builder/src builder/data builder/assets /tmp/lego-site/builder/
python3 -m http.server 8000 --directory /tmp/lego-site
```

- Catalog: http://127.0.0.1:8000/
- Builder: http://127.0.0.1:8000/builder/

Or serve this folder by itself:

```bash
cd builder
python3 -m http.server 8000
```

Open http://127.0.0.1:8000/ and click **Try an example**. Do not open the HTML file directly; ES modules need HTTP.

Check the pipeline without a browser:

```bash
node builder/test/validate.mjs
```

That parses the sample LDraw, checks every part and color against `data/catalog.json`, checks element ids, checks that nothing overlaps or floats, and checks the free/Pro clamps and affiliate helper.

Rebuild the catalog subset when Rebrickable updates (needs network):

```bash
python3 builder/tools/build_catalog_subset.py
```

## Try an example (no keys)

**Try an example** loads:

- `assets/sample-prompt.txt`
- `assets/sample-house.svg` (the picture)
- `assets/sample-house.obj` and `.mtl` (the mesh)

The mesh is voxelized and packed like any other model. You get the 3D view, the parts list CSV (including element ids), the BrickLink XML, and the LDraw file. This path does not ask for a key, does not use the daily picture counter, and is not locked behind Pro. On screen, the example also shows element ids. Other free builds still download the full CSV; the on-screen id column is the Collector view (see below).

Idea chips do the same kind of build from shapes in `src/lib/shapes.js`. They are free and unlimited.

## Keys

| Step | Service | Where to get a key | Stored as |
| --- | --- | --- | --- |
| Picture | xAI image generation, model `grok-imagine-image-2.0` | [console.x.ai](https://console.x.ai) | `localStorage` key `legoBuilder.xaiKey` |
| Shape | fal.ai, default `fal-ai/triposr` | [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys) | `legoBuilder.falKey` |

The key is sent only to that provider, or to the local proxy if you set one. It is not written into the repo.

Paste a key under Advanced. Free browsers get **3 keyed builds per UTC day** (`FLAGS.freeDailyKeyedGenerations`). A keyed build is one click that calls xAI and/or fal. The example and the idea chips do not count. If the day’s pictures are used up, the page does not stop a child mid-flow: it says so and still builds a known toy shape when it recognizes one.

Collector tools unlocked (`?pro=1`) remove that daily cap.

### If the browser blocks a provider

On 8 Dec 2026 a preflight to `https://api.x.ai/v1/images/generations` returned `Access-Control-Allow-Origin: *`, and `https://queue.fal.run` echoed the GitHub Pages origin and allowed `Authorization`. That can change. If a call fails before any HTTP status, the page treats it as a CORS block, explains it in Advanced, and falls back to a known shape or a flat brick picture of the image.

A local proxy, if you want one:

```bash
python3 builder/tools/dev-proxy.py
```

Then set Advanced → proxy to `http://127.0.0.1:8787`.

The proxy only forwards to `api.x.ai` and `*.fal.run` / `*.fal.media` / `*.fal.ai`. It passes the `Authorization` header through and does not print it. Do not put it on the public internet. The page calls `GET/POST {proxy}/proxy?url={encoded target}`.

The finished 3D file is often on a fal CDN. If that host is not in the list above, add it in `dev-proxy.py` or the download fails and the page uses a simpler shape.

## What the pipeline does

1. **Imagine.** xAI when a key and quota allow. Otherwise the sample picture, a chip sketch, or a picture you pick.
2. **Shape.** fal TripoSR (or Trellis if Collector tools are on) when a fal key and a picture exist. Otherwise a built-in toy mesh, or a height relief of the picture.
3. **Build.** Voxels are 1 stud by 1 plate (8 mm by 3.2 mm). Each layer is packed largest-brick-first. Even layers prefer pieces that run in X, odd layers in Z, with a small penalty when a new seam sits on a seam below. Three matching plate-layers become a brick when the color matches. A part that does not connect down to the ground by stud contact gets a 1×1 support column. The page says when it added those.

Large scanned meshes (more than a few thousand voxels) are hollowed so the model stays buildable. The built-in toys are small enough to stay solid.

Colors are the nearest catalog color in the active palette (CIE76 in Lab). The bright palette is the default. Classic / modern use the `y1` year on the Rebrickable color row. That is an era filter, not an official theme list.

## Limits

- Rectangular bricks and plates only (28 part numbers). No slopes, tiles, or hinges.
- The on-screen model is colored boxes, not official part meshes. Open the `.ldr` in Studio, LeoCAD, or LDCad to see real shapes.
- A set number does not reproduce the official model.
- Image-to-3D quality depends on fal and on the picture. Trellis is wired (`fal-ai/trellis`) but not something this repo can call without your key.
- Supports can appear under overhangs from a scanned mesh.
- BrickLink part ids for these basic parts match the Rebrickable design ids. That is not true for every LEGO® part.
- The catalog file is a subset, not the full database from `scripts/build_db.py`.

## Monetization

All prices, limits, affiliate ids, and flags live in [`src/config/plans.js`](src/config/plans.js). The rest of the page asks that module. There is no Stripe call and no account server.

### Free, and not gated

- Unlimited **Try an example**, with LDraw, CSV (including element ids), and BrickLink XML downloads
- Unlimited idea-chip builds
- 3 keyed picture/shape builds per UTC day, no account
- The kid path is never blocked mid-flow and never auto-opens the upgrade sheet

### Upsell points

These are the only prompts. None of them cover the model or stop the first download.

| Where | What the person sees | When |
| --- | --- | --- |
| Advanced → Collector tools | Controls visible, greyed, with a **Pro** badge | Always, until Pro is unlocked |
| Piece numbers table | **Pro** buttons in the part-number and element-id cells | Builds other than Try an example, until Pro. The CSV still has the ids. Try an example shows the ids on screen so the demo is complete. |
| Result, under the shop links | “Want more builds or Collector tools?” with See options / No thanks | After a successful build, once per browser session. Copy tells a child to ask a grown-up. |
| Advanced, near the keys | “Free new pictures left today” | Only inside Advanced |
| Keyed build when the day is used up | One sentence, then a toy shape if the words match a chip | Does not open the upgrade sheet by itself |
| Upgrade sheet | Placeholder plans, Coming soon, optional email saved only on this device | Only if someone clicks Pro, See options, or Coming soon |

### Placeholder plans (`PLANS` in `plans.js`)

- Free, $0
- Collector, **$7/month** (a placeholder in the $5–9 range)
- Build pack, **$6** for 20 pictures (placeholder credit pack; does not unlock Collector tools)

`CHECKOUT_URL` and `WAITLIST_URL` are empty. Coming soon explains that nothing is charged. An email is stored under `legoBuilder.waitlist` and is not sent anywhere.

### What Pro unlocks

- No daily cap on keyed builds (`FEATURES.unlimitedGenerations`)
- Width up to 32 studs and height up to 72 plates (`largeBuilds`, `highDetail`)
- Color era, bricks-only / plates-only, set-number label (`collectorControls`, `setRecreation`)
- On-screen element ids for every build (`elementIds`)
- fal Trellis instead of TripoSR (`better3d`)

### Dev toggle

- Open the builder with `?pro=1` to unlock Collector tools on this browser (`localStorage` key `legoBuilder.pro` = `1`)
- `?pro=0` locks them again
- The same switch is under Advanced → Testing → “Unlock Collector tools on this browser”

### Flag and storage names

| Name | Role |
| --- | --- |
| `FLAGS.freeDailyKeyedGenerations` | Default `3` |
| `FLAGS.freeMaxStuds` / `freeMaxPlates` | `16` / `30` |
| `FLAGS.proMaxStuds` / `proMaxPlates` | `32` / `72` |
| `FLAGS.elementIdTable` | `"pro"` (set to `"free"` to always show ids on screen) |
| `FLAGS.sampleShowsElementIds` | Example table shows ids |
| `FEATURES.*` | The Pro badges listed above |
| `isPro()` / `setPro()` / `applyProQuery()` | The unlock flag |
| `getQuota()` / `recordKeyedGeneration()` / `canStartKeyedGeneration()` | Daily counter `legoBuilder.quota` |
| `clampBuildOptions()` | Forces free limits even if the form is edited |
| `getCurrentUser()` | Always `null`. Login hook. |
| `saveBuildLocal()` / `cloudSaveBuild()` | Device saves now; `cloudSaveBuild` returns `{ ok: false, reason: "no-account" }` |
| `AFFILIATE.BRICKLINK_ID` | Placeholder `AFFILIATE_BRICKLINK_ID` |
| `AFFILIATE.LEGO_ID` | Placeholder `AFFILIATE_LEGO_ID` |
| `AFFILIATE.BRICKLINK_PARAM` | Query name `aff` |
| `AFFILIATE.LEGO_PARAM` | Query name `cmp` |

### Affiliate links

Every shop link is built by `withAffiliate()` / `shopLinks()` in `plans.js`. Placeholder ids are still appended so the wiring is visible. Replace the ids before a real campaign. A wrong id is only an extra query parameter; it does not create a sale.

| On the page | Function | Destination |
| --- | --- | --- |
| Buy these parts → Upload the shopping list on BrickLink | `shopLinks().bricklinkWanted` | BrickLink wanted-list upload |
| Buy these parts → Look up pieces on LEGO® Pick a Brick | `shopLinks().legoPickABrick` | LEGO® Pick a Brick |
| Buy these parts → Open BrickLink | `shopLinks().bricklinkHome` | BrickLink home |
| Piece-number links in the table (when ids are visible) | `shopLinks().part(partNum)` | BrickLink catalog item |

The Buy section also says some links may earn a small thank-you and to ask a grown-up before buying. Downloads themselves are files, not shop links.

### Making payments real

1. In Stripe, create a recurring Price for Collector (about $5–9) and a one-time Price for the credit pack.
2. Add a small backend. It creates a [Checkout Session](https://docs.stripe.com/payments/checkout) with the secret key. The static page must never see that secret. Set `CHECKOUT_URL` to that backend route, or have the button `POST` there and redirect to the returned `url`.
3. A webhook for `checkout.session.completed` records the entitlement (subscription active, or credits remaining).
4. Replace `isPro()` and `getQuota()` so they read that entitlement. A signed token or the login hook below is enough. Keep using `clampBuildOptions()` so the browser cannot simply raise the stud limit.
5. Point `WAITLIST_URL` at a real form if you want email off-device. Until then the email stays in `localStorage`.

Do not put a Stripe secret, a restricted key, or a customer’s card data in this repo or in `plans.js`.

### Accounts

No login is required. `getCurrentUser()` returns `null`. “Save on this device” keeps a short list in `legoBuilder.savedBuilds`. “Sign in (coming soon)” only explains that. When an account exists, return the user from `getCurrentUser()` and implement `cloudSaveBuild()`.

## Pages

Workflow: `.github/workflows/pages.yml`. It publishes `docs/` at the site root and this app at `/builder/`.

In the GitHub repo: **Settings → Pages → Build and deployment → Source: GitHub Actions.** The older “Deploy from a branch / docs” setting does not include this folder.

Expected URL after that, on `main`:

https://matthewemerykeck24601.github.io/open-lego-catalog/builder/

The workflow does not run for a pull request until it is merged.

## Credits

- Rebrickable catalog data.
- Packing pattern (largest piece first, seam direction flipped each layer, stud contact, support columns) follows the approach described by [hamnaanaa/brickify](https://github.com/hamnaanaa/brickify) (MIT). `src/lib/brickify.js` is a separate implementation and does not copy that project’s source. BrickLink color ids for this palette were checked against the same public color mapping.
- LDraw is the file format used by Studio, LeoCAD, and LDCad.
