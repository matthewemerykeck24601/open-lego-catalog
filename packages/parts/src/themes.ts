/**
 * Design themes the family can pick when they start ("City", "Knights",
 * "Space"...). A theme steers two things:
 *  - which parts and colors the designer finds first: per-theme part and color
 *    scores are computed from real set inventories (scripts/import-themes.ts,
 *    data/themes.json);
 *  - how the designer thinks: the guidance below goes into the prompt.
 *
 * Rebrickable theme ids are top-level themes; their sub-themes are included.
 * Labels are generic on purpose.
 */
export interface ThemeDef {
  id: string;
  label: string;
  description: string;
  /** Rebrickable top-level theme ids whose sets define the theme's parts and colors. */
  rebrickableThemes: number[];
  /** How a designer should think about this theme. */
  guidance: string;
}

export const THEMES: ThemeDef[] = [
  {
    id: "city",
    label: "City",
    description: "Fire stations, police, shops, vehicles and everyday town life.",
    rebrickableThemes: [52, 50],
    guidance:
      "Realistic modern town. Buildings have big windows, signs on tiles, awnings, street furniture (lamp posts, benches, cones, bins) and a sidewalk apron. Service buildings use bold primary colors (red fire, blue/white police) with dark bluish gray roofs and light bluish gray concrete. Vehicles are 4-6 studs wide with windscreens, light bricks, grilles and wedge or slope hoods. Add a small scene around the building: trees, parked vehicle, road markings.",
  },
  {
    id: "knights",
    label: "Knights & Castles",
    description: "Castles, towers, gates, villages and knights.",
    rebrickableThemes: [186],
    guidance:
      "Medieval stone. Walls in light/dark bluish gray masonry bricks with uneven texture, battlements (alternating 1x1 bricks on top), arches over gates and windows, round or square towers with cone or steep roofs, wooden details in reddish brown (doors, beams, palisade logs), banners and flags in bold colors. Ground in green and tan with rocks, trees and a path. Avoid modern windows; prefer arches and narrow openings.",
  },
  {
    id: "space",
    label: "Space",
    description: "Shuttles, rockets, rovers and moon bases.",
    rebrickableThemes: [126],
    guidance:
      "Sleek sci-fi. Vehicles use wedge plates for wings, slopes and curved slopes for noses, trans-colored windscreens and canopies, grille tiles and tiles for smooth panels, round parts and cones for engines and thrusters, antennas and dishes. Colors: white or light gray hulls with one accent (blue, black, trans colors). Bases have domes, landing pads of tiles, and antennas. Keep surfaces smooth with tiles; studs only where things attach.",
  },
  {
    id: "homes",
    label: "Homes & Village",
    description: "Houses, cottages, shops and gardens.",
    rebrickableThemes: [22],
    guidance:
      "Cozy, detailed buildings. Mix wall colors and textures (masonry, logs, plain), pitched roofs with overhangs and chimneys, plenty of windows with shutters or flower boxes, a front door with a step, and a garden: fences, flowers, bushes, a tree, a tiled path. Warm palettes (tan, white, reddish brown, dark red, sand green, medium nougat).",
  },
  {
    id: "racing",
    label: "Race Cars",
    description: "Race cars, trucks and fast vehicles.",
    rebrickableThemes: [112, 601],
    guidance:
      "Low, wide and smooth vehicles. Build on plates, shape the body with wedge plates, curved slopes, cheese slopes and tiles so little studs show, add a windscreen, a spoiler on the back, light bricks and grilles at the front, and a racing number or stripe in a contrasting color. Bright main color (red, yellow, blue, orange) with black details.",
  },
  {
    id: "trains",
    label: "Trains",
    description: "Engines, wagons, stations and tracks.",
    rebrickableThemes: [233],
    guidance:
      "Long, narrow vehicles 6 studs wide on plates. Engines have a cab with windows, a boiler or hood made of round bricks or curved slopes, buffers at both ends, lights and a chimney or roof details. Stations have platforms of tiles, a canopy roof, benches and a clock. Classic colors: black/red steam, blue/yellow modern.",
  },
  {
    id: "pirates",
    label: "Pirates",
    description: "Pirate ships, islands, forts and treasure.",
    rebrickableThemes: [147],
    guidance:
      "Adventure on the water. Ships have a hull of curved and inverted slopes in reddish brown or black, decks of tiles and plates, masts from round bricks with sails and flags, railings of fences, and cannons. Islands have sand (tan) and palm-like plants, rocks in gray, and a treasure chest. Forts are stone and wood with flags.",
  },
  {
    id: "ninjas",
    label: "Ninjas & Dragons",
    description: "Temples, dojos, dragons and mountain hideouts.",
    rebrickableThemes: [435],
    guidance:
      "Eastern-inspired fantasy. Buildings stack in tiers with wide curved roofs (slopes and curved slopes) in dark red, dark green or gold-like yellow, posts of round bricks, lanterns, steps and rocks. Dragons and creatures are sculpted from slopes, curved slopes and wedges with bright accent colors.",
  },
];

export const THEME_BY_ID = new Map(THEMES.map((t) => [t.id, t]));
