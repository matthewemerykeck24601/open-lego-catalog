/**
 * Monetization and feature flags for the imagination builder.
 *
 * This is the only module the page should ask about prices, limits,
 * affiliate ids, or whether Collector tools are unlocked. A later
 * Stripe backend can replace isPro(), getQuota(), and getCurrentUser()
 * without rewriting the rest of the app. Do not put a secret key here.
 *
 * Real payments later need:
 * 1. Stripe Checkout Prices: a recurring Collector plan (about $5–9)
 *    and one-time credit packs.
 * 2. A tiny backend that creates a Checkout Session (the Stripe secret
 *    stays on the server) and a webhook for checkout.session.completed.
 * 3. Something that remembers the entitlement: a signed token, or the
 *    optional login hook below. Then point isPro() at that result.
 * 4. Replace CHECKOUT_URL with the backend route. The static page
 *    only redirects; it never sees card numbers.
 */

export const FLAGS = {
  /** Keyed image / 3D calls per UTC day for people who are not Pro. */
  freeDailyKeyedGenerations: 3,
  freeMaxStuds: 16,
  freeMaxPlates: 30,
  proMaxStuds: 32,
  proMaxPlates: 72,
  /**
   * "pro" = on-screen element-id column is locked unless Pro or the
   * no-key sample. The downloaded CSV always includes element ids.
   */
  elementIdTable: "pro",
  /** The bundled example always shows element ids on screen. */
  sampleShowsElementIds: true,
};

/** Placeholder shop ids. Replace before any real affiliate campaign. */
export const AFFILIATE = {
  BRICKLINK_ID: "AFFILIATE_BRICKLINK_ID",
  LEGO_ID: "AFFILIATE_LEGO_ID",
  BRICKLINK_PARAM: "aff",
  LEGO_PARAM: "cmp",
};

/** Empty until a Checkout or waitlist endpoint exists. */
export const CHECKOUT_URL = "";
export const WAITLIST_URL = "";

export const XAI_IMAGE_MODEL = "grok-imagine-image-2.0";

export const IMAGE_TO_3D = {
  standard: {
    id: "fal-ai/triposr",
    label: "Standard shape",
    pro: false,
  },
  better: {
    id: "fal-ai/trellis",
    label: "Sharper shape",
    pro: true,
  },
};

export const PLANS = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    cadence: "forever",
    blurb: "Examples forever, plus a few brand-new pictures each day.",
    items: [
      "Unlimited Try an example",
      `${FLAGS.freeDailyKeyedGenerations} new pictures a day when a grown-up adds a key`,
      "A 3D brick model, a parts list, and shop links",
    ],
  },
  {
    id: "collector-month",
    name: "Collector",
    price: "$7/month",
    cadence: "monthly",
    blurb: "A placeholder price between $5 and $9. Nothing is charged.",
    items: [
      "Unlimited new pictures",
      "Bigger builds and higher detail",
      "Collector tools: scale, part rules, set number",
      "Element ids on screen, and the sharper 3D model",
    ],
  },
  {
    id: "pack-20",
    name: "Build pack",
    price: "$6",
    cadence: "once",
    blurb: "A placeholder credit pack. Nothing is charged.",
    items: ["20 extra new pictures", "Does not unlock Collector tools"],
  },
];

export const FEATURES = {
  collectorControls: { pro: true, label: "Collector tools" },
  largeBuilds: { pro: true, label: "Bigger builds" },
  highDetail: { pro: true, label: "More detail" },
  better3d: { pro: true, label: "Sharper 3D" },
  unlimitedGenerations: { pro: true, label: "Unlimited new pictures" },
  elementIds: { pro: true, label: "Element IDs" },
  setRecreation: { pro: true, label: "Set number" },
};

const PRO_KEY = "legoBuilder.pro";
const QUOTA_KEY = "legoBuilder.quota";
const WAITLIST_KEY = "legoBuilder.waitlist";
const SAVED_KEY = "legoBuilder.savedBuilds";

let testStore = null;

/** @param {Map<string, string> | null} map */
export function __setStoreForTests(map) {
  testStore = map;
}

function rawGet(key) {
  if (testStore) return testStore.has(key) ? testStore.get(key) : null;
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function rawSet(key, value) {
  if (testStore) {
    testStore.set(key, value);
    return;
  }
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

function rawDel(key) {
  if (testStore) {
    testStore.delete(key);
    return;
  }
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function isPro() {
  return rawGet(PRO_KEY) === "1";
}

export function setPro(on) {
  if (on) rawSet(PRO_KEY, "1");
  else rawDel(PRO_KEY);
}

/**
 * Read ?pro=1 / ?pro=0 once at startup. 1 unlocks Collector tools on
 * this browser so the flow can be tested before payments exist.
 */
export function applyProQuery(search) {
  const params = new URLSearchParams(search || "");
  if (!params.has("pro")) return isPro();
  const on = params.get("pro") === "1";
  setPro(on);
  return on;
}

export function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

export function getQuota() {
  const limit = FLAGS.freeDailyKeyedGenerations;
  if (isPro()) {
    return { limit: Infinity, used: 0, remaining: Infinity, day: utcDay(), pro: true };
  }
  let used = 0;
  const day = utcDay();
  try {
    const parsed = JSON.parse(rawGet(QUOTA_KEY) || "null");
    if (parsed && parsed.day === day) used = Number(parsed.count) || 0;
  } catch {
    used = 0;
  }
  return { limit, used, remaining: Math.max(0, limit - used), day, pro: false };
}

export function recordKeyedGeneration() {
  if (isPro()) return getQuota();
  const q = getQuota();
  rawSet(QUOTA_KEY, JSON.stringify({ day: q.day, count: q.used + 1 }));
  return getQuota();
}

export function refundKeyedGeneration() {
  if (isPro()) return getQuota();
  const q = getQuota();
  rawSet(QUOTA_KEY, JSON.stringify({ day: q.day, count: Math.max(0, q.used - 1) }));
  return getQuota();
}

export function canStartKeyedGeneration() {
  if (isPro()) return true;
  return getQuota().remaining > 0;
}

/**
 * Force a build onto the free limits unless Collector tools are unlocked.
 * The UI also disables the controls; this is the guarantee.
 */
export function clampBuildOptions(opts) {
  const pro = isPro();
  const studs = clampInt(opts.studs, 8, pro ? FLAGS.proMaxStuds : FLAGS.freeMaxStuds);
  const maxPlates = clampInt(opts.maxPlates, 6, pro ? FLAGS.proMaxPlates : FLAGS.freeMaxPlates);
  const detail = pro && (opts.detail === "more" || opts.detail === "solid") ? opts.detail : "simple";
  const palette = pro && opts.palette && opts.palette !== "bright" ? opts.palette : "bright";
  const partsMode = pro && (opts.partsMode === "bricks" || opts.partsMode === "plates") ? opts.partsMode : "any";
  let meshModel = "standard";
  if (pro && opts.meshModel === "better") meshModel = "better";
  const referenceSet = pro ? sanitizeSetNumber(opts.referenceSet) : "";
  return { studs, maxPlates, detail, palette, partsMode, meshModel, referenceSet, pro };
}

export function canSeeElementIds(source) {
  if (FLAGS.elementIdTable === "free") return true;
  if (FLAGS.sampleShowsElementIds && source === "sample") return true;
  return isPro();
}

export function sanitizeSetNumber(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (!/^[0-9A-Za-z][0-9A-Za-z_.-]{1,20}$/.test(text)) return "";
  return text;
}

function clampInt(value, min, max) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * Every outbound shop link goes through here so affiliate params
 * stay in one place. Placeholder ids are still appended so the
 * wiring is visible before a real program id exists.
 */
export function withAffiliate(url, which) {
  const lego = which === "lego";
  const param = lego ? AFFILIATE.LEGO_PARAM : AFFILIATE.BRICKLINK_PARAM;
  const id = lego ? AFFILIATE.LEGO_ID : AFFILIATE.BRICKLINK_ID;
  const u = new URL(url);
  u.searchParams.set(param, id);
  return u.toString();
}

export function shopLinks() {
  return {
    bricklinkWanted: withAffiliate("https://www.bricklink.com/v2/wanted/upload.page", "bricklink"),
    bricklinkHome: withAffiliate("https://www.bricklink.com/v2/main.page", "bricklink"),
    legoPickABrick: withAffiliate("https://www.lego.com/en-us/pick-and-build/pick-a-brick", "lego"),
    part(partNum) {
      const id = encodeURIComponent(partNum);
      return withAffiliate(`https://www.bricklink.com/v2/catalog/catalogitem.page?P=${id}`, "bricklink");
    },
  };
}

/**
 * Login hook. Always null until an account backend exists.
 * saveBuild() still stores a copy on this device.
 */
export function getCurrentUser() {
  return null;
}

export function saveBuildLocal(entry) {
  const list = listSavedBuilds();
  list.unshift({
    id: `${Date.now()}`,
    savedAt: new Date().toISOString(),
    title: entry.title || "My brick model",
    pieces: entry.pieces || 0,
    source: entry.source || "",
  });
  rawSet(SAVED_KEY, JSON.stringify(list.slice(0, 12)));
  return { ok: true, where: "device", cloud: false, user: getCurrentUser() };
}

export function listSavedBuilds() {
  try {
    const parsed = JSON.parse(rawGet(SAVED_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Stub for a future POST /api/builds. Not called while getCurrentUser() is null. */
export async function cloudSaveBuild() {
  return { ok: false, reason: "no-account" };
}

export function saveWaitlistEmail(email) {
  const clean = String(email || "").trim().slice(0, 120);
  if (!clean || !clean.includes("@")) return { ok: false };
  rawSet(WAITLIST_KEY, JSON.stringify({ email: clean, at: new Date().toISOString() }));
  return { ok: true, localOnly: true };
}

export function imageModelId(meshModel) {
  const key = meshModel === "better" ? "better" : "standard";
  return IMAGE_TO_3D[key];
}
