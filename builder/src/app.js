import { indexCatalog } from "./lib/color.js";
import { parseObj } from "./lib/mesh.js";
import { buildSet } from "./lib/pipeline.js";
import { reliefFromImage } from "./lib/voxelize.js";
import { IDEAS, matchIdea } from "./lib/shapes.js";
import { createViewer } from "./lib/viewer.js";
import { ProviderError, buildImagePrompt, generateImage, imageToMesh, pixelsFromImage, shrinkDataUrl } from "./lib/providers.js";
import {
  CHECKOUT_URL,
  FLAGS,
  PLANS,
  applyProQuery,
  canSeeElementIds,
  canStartKeyedGeneration,
  clampBuildOptions,
  getCurrentUser,
  getQuota,
  imageModelId,
  isPro,
  listSavedBuilds,
  recordKeyedGeneration,
  saveBuildLocal,
  saveWaitlistEmail,
  setPro,
  shopLinks,
} from "./config/plans.js";

const $ = (id) => document.getElementById(id);
const KEYS = { xai: "legoBuilder.xaiKey", fal: "legoBuilder.falKey", proxy: "legoBuilder.proxy" };
const UPSELL_KEY = "legoBuilder.hideUpsell";

let catalog = null;
let viewer = null;
let running = false;
let last = null;
let layerIndex = 0;
let levels = [];

function say(text) {
  $("status").textContent = text;
}

function setStep(name) {
  for (const id of ["imagine", "shape", "build"]) {
    const el = $(`step-${id}`);
    const on = id === name;
    el.classList.toggle("on", on);
    if (on) el.setAttribute("aria-current", "step");
    else el.removeAttribute("aria-current");
  }
}

function showProgress() {
  $("progress").hidden = false;
  $("result").hidden = true;
}

function tech(message) {
  const el = $("tech");
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = message;
}

function readKeys() {
  return {
    xai: $("xai-key").value.trim(),
    fal: $("fal-key").value.trim(),
    proxy: $("proxy").value.trim(),
  };
}

function saveKeys() {
  const keys = readKeys();
  localStorage.setItem(KEYS.xai, keys.xai);
  localStorage.setItem(KEYS.fal, keys.fal);
  localStorage.setItem(KEYS.proxy, keys.proxy);
}

function loadKeys() {
  $("xai-key").value = localStorage.getItem(KEYS.xai) || "";
  $("fal-key").value = localStorage.getItem(KEYS.fal) || "";
  $("proxy").value = localStorage.getItem(KEYS.proxy) || "";
}

function formOptions() {
  return clampBuildOptions({
    studs: Number($("studs").value),
    maxPlates: Number($("plates").value),
    detail: $("detail").value,
    palette: $("palette").value,
    partsMode: $("parts-mode").value,
    meshModel: $("mesh-model").value,
    referenceSet: $("set-number").value,
  });
}

function updateQuota() {
  const q = getQuota();
  $("quota").textContent = q.pro
    ? "Collector tools are on for this browser. New pictures are not limited."
    : `Free new pictures left today: ${q.remaining} of ${q.limit}. Examples never use these up. The day resets at midnight UTC.`;
}

function applyLocks() {
  const pro = isPro();
  $("collector-fields").classList.toggle("locked", !pro);
  $("dev-pro").checked = pro;
  for (const input of $("collector-fields").querySelectorAll("input, select, textarea")) {
    input.tabIndex = pro ? 0 : -1;
    input.setAttribute("aria-disabled", pro ? "false" : "true");
  }
  if (!pro) {
    if (Number($("studs").value) > FLAGS.freeMaxStuds) $("studs").value = String(FLAGS.freeMaxStuds);
    if (Number($("plates").value) > FLAGS.freeMaxPlates) $("plates").value = String(FLAGS.freeMaxPlates);
    $("detail").value = "simple";
    $("palette").value = "bright";
    $("parts-mode").value = "any";
    $("mesh-model").value = "standard";
    $("set-number").value = "";
    $("long-desc").value = "";
  }
  $("studs-out").textContent = $("studs").value;
  $("plates-out").textContent = $("plates").value;
  updateQuota();
  if (last) renderTable();
}

function openUpgrade() {
  $("upgrade-lead").textContent = isPro()
    ? "Collector tools are unlocked on this browser. Nothing is being charged."
    : "Ask a grown-up before using anything here. Nothing is for sale yet, and nobody will be charged.";
  $("upgrade").showModal();
  $("upgrade-close").focus();
}

function renderPlans() {
  const box = $("plan-list");
  box.replaceChildren();
  for (const plan of PLANS) {
    const card = document.createElement("article");
    card.className = "plan";
    const title = document.createElement("h3");
    title.textContent = `${plan.name} · ${plan.price}`;
    const blurb = document.createElement("p");
    blurb.textContent = plan.blurb;
    const list = document.createElement("ul");
    for (const item of plan.items) {
      const li = document.createElement("li");
      li.textContent = item;
      list.append(li);
    }
    card.append(title, blurb, list);
    box.append(card);
  }
}

function renderChips() {
  const box = $("chips");
  for (const idea of IDEAS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = idea.label;
    button.addEventListener("click", () => {
      $("idea").value = idea.prompt;
      startIdea(idea);
    });
    box.append(button);
  }
}

function renderSaved() {
  const list = $("saved");
  list.replaceChildren();
  for (const item of listSavedBuilds()) {
    const li = document.createElement("li");
    li.textContent = `${item.title} · ${item.pieces} pieces`;
    list.append(li);
  }
}

function paintIdea(id) {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#8ecae6";
  ctx.fillRect(0, 0, 480, 360);
  ctx.fillStyle = "#2f9e44";
  ctx.fillRect(0, 250, 480, 110);
  const blobs = {
    rocket: ["#f4f4f4", "#c91a09", "#0055bf"],
    dragon: ["#237841", "#f2cd37", "#c91a09"],
    house: ["#c91a09", "#f7f7f7", "#f2cd37"],
    car: ["#c91a09", "#0055bf", "#05131d"],
    castle: ["#a0a5a9", "#0055bf", "#582a12"],
    dinosaur: ["#237841", "#f2cd37", "#c91a09"],
  };
  const colors = blobs[id] || blobs.house;
  ctx.fillStyle = colors[0];
  ctx.fillRect(150, 120, 180, 140);
  ctx.fillStyle = colors[1];
  ctx.beginPath();
  ctx.moveTo(140, 130);
  ctx.lineTo(240, 60);
  ctx.lineTo(340, 130);
  ctx.fill();
  ctx.fillStyle = colors[2];
  ctx.fillRect(210, 180, 50, 80);
  return canvas.toDataURL("image/png");
}

function showImage(src, alt) {
  const img = $("concept");
  img.src = src;
  img.alt = alt;
  img.hidden = false;
}

async function ownPictureUrl() {
  const file = $("own-picture").files && $("own-picture").files[0];
  if (!file) return "";
  const url = URL.createObjectURL(file);
  try {
    return await shrinkDataUrl(url, 768);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function busy(on) {
  running = on;
  $("build-btn").disabled = on;
  $("example-btn").disabled = on;
  $("build-btn").textContent = on ? "Building…" : "Build my brick model";
}

async function startSample() {
  if (running) return;
  busy(true);
  tech("");
  showProgress();
  try {
    const prompt = (await fetch("assets/sample-prompt.txt").then((r) => r.text())).trim();
    $("idea").value = prompt;
    setStep("imagine");
    say("Here is a picture I already have.");
    showImage("assets/sample-house.svg", "Sample picture of a little red house with a white roof and a yellow door");
    await pause();
    setStep("shape");
    say("Using the sample shape. No key needed.");
    const [obj, mtl] = await Promise.all([
      fetch("assets/sample-house.obj").then((r) => r.text()),
      fetch("assets/sample-house.mtl").then((r) => r.text()),
    ]);
    const mesh = parseObj(obj, mtl);
    await pause();
    setStep("build");
    say("Stacking the bricks…");
    await pause();
    const options = {
      studs: FLAGS.freeMaxStuds,
      maxPlates: FLAGS.freeMaxPlates,
      detail: "simple",
      palette: "bright",
      partsMode: "any",
      meshModel: "standard",
      referenceSet: "",
      pro: false,
    };
    const result = buildSet({
      mesh,
      catalog,
      options,
      meta: { filename: "sample-house.ldr", title: "Sample house", source: "sample" },
    });
    showResult(result, "sample", "Sample house");
  } catch (error) {
    say("The example did not load. Refresh the page and try again.");
    tech(String(error && error.message ? error.message : error));
  } finally {
    busy(false);
  }
}

async function startIdea(idea) {
  if (running) return;
  busy(true);
  tech("");
  showProgress();
  try {
    setStep("imagine");
    say("I know this toy, so I drew a simple picture.");
    showImage(paintIdea(idea.id), `Simple picture for ${idea.label}`);
    await pause();
    setStep("shape");
    say("Using a toy shape I already know.");
    await pause();
    setStep("build");
    say("Stacking the bricks…");
    await pause();
    const result = buildSet({
      mesh: idea.mesh(),
      catalog,
      options: formOptions(),
      meta: { filename: `${idea.id}.ldr`, title: idea.label, source: "idea" },
    });
    showResult(result, "idea", idea.label);
  } catch (error) {
    say("That idea did not build. Try the example.");
    tech(String(error && error.message ? error.message : error));
  } finally {
    busy(false);
  }
}

async function startFromPrompt(event) {
  event.preventDefault();
  if (running) return;
  const text = $("idea").value.trim();
  if (!text) {
    $("idea").focus();
    return;
  }
  const idea = matchIdea(text);
  const keys = readKeys();
  const pro = isPro();
  const extra = pro ? $("long-desc").value.trim() : "";
  let uploaded = "";
  try {
    uploaded = await ownPictureUrl();
  } catch {
    uploaded = "";
  }
  const wantsKeyed = Boolean((keys.xai && !uploaded) || (keys.fal && (keys.xai || uploaded)));
  if (!wantsKeyed) {
    if (idea) {
      await startIdea(idea);
      return;
    }
    showProgress();
    say("Tap an idea, or try the example. A grown-up can add a picture key in Advanced for a brand-new picture.");
    return;
  }
  if (!canStartKeyedGeneration()) {
    showProgress();
    say("Today's free new pictures are used up. I can still build an idea you tap.");
    if (idea) await startIdea(idea);
    return;
  }

  busy(true);
  tech("");
  showProgress();
  let spent = false;
  try {
    let imageUrl = uploaded;
    if (!imageUrl && keys.xai) {
      setStep("imagine");
      say("Dreaming up a picture…");
      try {
        imageUrl = await generateImage({
          prompt: buildImagePrompt(text, extra, pro),
          apiKey: keys.xai,
          proxy: keys.proxy,
          model: undefined,
        });
        imageUrl = await shrinkDataUrl(imageUrl, 768);
        recordKeyedGeneration();
        spent = true;
        updateQuota();
        showImage(imageUrl, `Picture for: ${text}`);
      } catch (error) {
        const friendly = error instanceof ProviderError ? error.message : "The picture helper did not answer.";
        say(idea ? `${friendly} I will build a toy shape instead.` : friendly);
        tech(error instanceof ProviderError ? `${error.code}: ${error.message}` : String(error.message || error));
        if (idea) {
          busy(false);
          await startIdea(idea);
          return;
        }
      }
    } else if (imageUrl) {
      setStep("imagine");
      say("Using your picture.");
      showImage(imageUrl, "Picture you chose");
    }

    let mesh = null;
    let source = "mesh";
    if (imageUrl && keys.fal) {
      setStep("shape");
      say("Making a shape from the picture…");
      try {
        const model = imageModelId(formOptions().meshModel);
        mesh = await imageToMesh({
          imageUrl,
          apiKey: keys.fal,
          proxy: keys.proxy,
          modelId: model.id,
          onTick: () => say("Still making the shape…"),
        });
        if (!spent) {
          recordKeyedGeneration();
          spent = true;
          updateQuota();
        }
      } catch (error) {
        say("I could not make a 3D shape, so I will use a simpler build.");
        tech(error instanceof ProviderError ? `${error.code}: ${error.message}` : String(error.message || error));
      }
    }

    setStep("build");
    say("Stacking the bricks…");
    await pause();
    const options = formOptions();
    let result;
    let title = text.slice(0, 60);
    if (mesh) {
      const pixels = imageUrl ? await pixelsFromImage(imageUrl).catch(() => null) : null;
      result = buildSet({
        mesh,
        catalog,
        options,
        imagePixels: pixels,
        meta: { filename: fileName(options, "my-set"), title, source: "mesh" },
      });
      source = "mesh";
    } else if (idea) {
      result = buildSet({
        mesh: idea.mesh(),
        catalog,
        options,
        meta: { filename: fileName(options, idea.id), title: idea.label, source: "idea" },
      });
      source = "idea";
      title = idea.label;
      say("I used a toy shape I already know.");
    } else if (imageUrl) {
      const pixels = await pixelsFromImage(imageUrl);
      const grid = reliefFromImage(pixels, options);
      result = buildSet({
        grid,
        catalog,
        options,
        meta: { filename: fileName(options, "picture"), title, source: "relief" },
      });
      source = "relief";
      say("I turned the picture into a flat brick picture.");
    } else {
      say("Tap an idea and I will build that.");
      return;
    }
    showResult(result, source, title);
  } catch (error) {
    say("That did not build. Try an example.");
    tech(String(error && error.message ? error.message : error));
  } finally {
    busy(false);
  }
}

function fileName(options, stem) {
  const safe = options.referenceSet ? `set-${options.referenceSet}` : stem;
  return `${safe}.ldr`.replace(/[^A-Za-z0-9._-]/g, "");
}

function showResult(result, source, title) {
  last = { result, source, title };
  $("progress").hidden = false;
  $("result").hidden = false;
  setStep("build");
  const n = result.report.pieces;
  $("piece-count").textContent = n === 1 ? "This one uses 1 piece." : `This one uses ${n} pieces.`;
  $("view").setAttribute("aria-label", `Brick model, ${n} pieces`);
  const note = $("support-note");
  if (result.report.supports > 0) {
    note.hidden = false;
    note.textContent = "I tucked a few extra bricks underneath so nothing floats.";
  } else {
    note.hidden = true;
  }
  const list = $("kid-list");
  list.replaceChildren();
  for (const line of result.kidLines) {
    const li = document.createElement("li");
    li.textContent = line;
    list.append(li);
  }
  try {
    if (!viewer) viewer = createViewer($("view"));
    if (viewer) viewer.setModel(result.parts, catalog);
    else $("view").setAttribute("aria-label", "3D view is not available in this browser. The parts list still works.");
  } catch (error) {
    $("view").setAttribute("aria-label", "3D view failed. The parts list still works.");
    tech(String(error && error.message ? error.message : error));
  }
  levels = [...new Set(result.parts.map((p) => p.y0))].sort((a, b) => a - b);
  layerIndex = levels.length - 1;
  showLayer();
  renderBuy();
  renderTable();
  maybeUpsell();
  $("save-note").textContent = "";
  say("Your brick model is ready.");
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderBuy() {
  const shops = shopLinks();
  const box = $("buy");
  box.replaceChildren();
  const links = [
    [shops.bricklinkWanted, "Upload the shopping list on BrickLink"],
    [shops.legoPickABrick, "Look up pieces on LEGO® Pick a Brick"],
    [shops.bricklinkHome, "Open BrickLink"],
  ];
  for (const [href, text] of links) {
    box.append(externalLink(href, text));
  }
}

function externalLink(href, text) {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = text;
  return a;
}

function renderTable() {
  if (!last) return;
  const see = canSeeElementIds(last.source);
  $("id-badge").hidden = see;
  const shops = shopLinks();
  const table = document.createElement("table");
  const head = document.createElement("tr");
  for (const label of ["Part", "Name", "Color", "Qty", "Element id"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    head.append(th);
  }
  const thead = document.createElement("thead");
  thead.append(head);
  const body = document.createElement("tbody");
  for (const group of last.result.groups) {
    const tr = document.createElement("tr");
    tr.append(see ? linkCell(shops.part(group.part_num), group.part_num) : lockCell("Part number"));
    const name = document.createElement("td");
    name.textContent = group.name;
    const color = document.createElement("td");
    color.textContent = group.color;
    const qty = document.createElement("td");
    qty.textContent = String(group.qty);
    tr.append(name, color, qty);
    if (see) {
      const el = document.createElement("td");
      el.textContent = group.element_id || "—";
      tr.append(el);
    } else {
      tr.append(lockCell("Element id"));
    }
    body.append(tr);
  }
  table.append(thead, body);
  $("piece-table").replaceChildren(table);
}

function linkCell(href, text) {
  const td = document.createElement("td");
  td.append(externalLink(href, text));
  return td;
}

function lockCell(label) {
  const td = document.createElement("td");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "pro-badge";
  button.textContent = "Pro";
  button.setAttribute("aria-label", `${label} is a Collector tool`);
  button.addEventListener("click", openUpgrade);
  td.append(button);
  return td;
}

function showLayer() {
  if (!last || !levels.length) return;
  const y = levels[layerIndex];
  if (viewer) viewer.setLayer(y);
  const canvas = $("layer");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f7f1e6";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const parts = [...last.result.parts].sort((a, b) => a.y0 - b.y0 || a.z0 - b.z0 || a.x0 - b.x0);
  let maxX = 1;
  let maxZ = 1;
  for (const p of parts) {
    maxX = Math.max(maxX, p.x0 + p.w);
    maxZ = Math.max(maxZ, p.z0 + p.d);
  }
  const pad = 16;
  const scale = Math.min((canvas.width - pad * 2) / maxX, (canvas.height - pad * 2) / maxZ);
  const byId = catalog.byId;
  for (const p of parts) {
    if (p.y0 > y) continue;
    const color = byId.get(p.colorId);
    ctx.globalAlpha = p.y0 === y ? 1 : 0.35;
    ctx.fillStyle = color ? `#${color.rgb}` : "#888";
    ctx.fillRect(pad + p.x0 * scale, pad + p.z0 * scale, p.w * scale - 1, p.d * scale - 1);
  }
  ctx.globalAlpha = 1;
  $("layer-label").textContent = `Layer ${layerIndex + 1} of ${levels.length}`;
  $("layer").setAttribute("aria-label", `Top view, layer ${layerIndex + 1} of ${levels.length}`);
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function maybeUpsell() {
  let hidden = false;
  try {
    hidden = sessionStorage.getItem(UPSELL_KEY) === "1";
  } catch {
    hidden = false;
  }
  $("upsell").hidden = hidden;
}

function pause() {
  return new Promise((resolve) => setTimeout(resolve, 40));
}

function bootPlans() {
  applyProQuery(location.search);
  renderPlans();
  renderChips();
  loadKeys();
  applyLocks();
  renderSaved();
}

async function main() {
  bootPlans();
  const raw = await fetch(new URL("../data/catalog.json", import.meta.url)).then((r) => r.json());
  catalog = indexCatalog(raw);
  $("idea-form").addEventListener("submit", startFromPrompt);
  $("key-form").addEventListener("submit", (event) => event.preventDefault());
  $("example-btn").addEventListener("click", startSample);
  $("turn-left").addEventListener("click", () => viewer && viewer.spin(-1));
  $("turn-right").addEventListener("click", () => viewer && viewer.spin(1));
  $("layer-prev").addEventListener("click", () => {
    layerIndex = Math.max(0, layerIndex - 1);
    showLayer();
  });
  $("layer-next").addEventListener("click", () => {
    layerIndex = Math.min(levels.length - 1, layerIndex + 1);
    showLayer();
  });
  $("dl-csv").addEventListener("click", () => {
    if (!last) return;
    download("parts-list.csv", last.result.files.csv, "text/csv");
  });
  $("dl-xml").addEventListener("click", () => {
    if (!last) return;
    download("bricklink-wanted.xml", last.result.files.xml, "application/xml");
  });
  $("dl-ldr").addEventListener("click", () => {
    if (!last) return;
    const name = last.result.files.ldr.match(/^0 FILE (\S+)/);
    download(name ? name[1] : "my-set.ldr", last.result.files.ldr, "text/plain");
  });
  $("again").addEventListener("click", () => {
    $("result").hidden = true;
    $("idea").focus();
  });
  $("upsell-no").addEventListener("click", () => {
    try {
      sessionStorage.setItem(UPSELL_KEY, "1");
    } catch {
      /* ignore */
    }
    $("upsell").hidden = true;
  });
  $("upsell-more").addEventListener("click", openUpgrade);
  $("open-pro").addEventListener("click", openUpgrade);
  $("collector-fields").addEventListener("click", (event) => {
    if (isPro()) return;
    event.preventDefault();
    openUpgrade();
  });
  $("upgrade-close").addEventListener("click", () => $("upgrade").close());
  $("upgrade").addEventListener("click", (event) => {
    if (event.target === $("upgrade")) $("upgrade").close();
  });
  $("checkout").addEventListener("click", () => {
    if (CHECKOUT_URL) {
      location.href = CHECKOUT_URL;
      return;
    }
    $("checkout-note").hidden = false;
    $("checkout-note").textContent = "Payments are not turned on. A grown-up can check back later. Nothing will be charged.";
  });
  $("waitlist").addEventListener("submit", (event) => {
    event.preventDefault();
    const saved = saveWaitlistEmail($("wait-email").value);
    $("wait-note").textContent = saved.ok
      ? "Saved on this device only. There is no signup page yet."
      : "Type an email with an @ in it.";
  });
  $("dev-pro").addEventListener("change", () => {
    setPro($("dev-pro").checked);
    applyLocks();
  });
  for (const id of ["xai-key", "fal-key", "proxy"]) {
    $(id).addEventListener("change", saveKeys);
  }
  $("clear-keys").addEventListener("click", () => {
    localStorage.removeItem(KEYS.xai);
    localStorage.removeItem(KEYS.fal);
    localStorage.removeItem(KEYS.proxy);
    loadKeys();
  });
  $("studs").addEventListener("input", () => {
    $("studs-out").textContent = $("studs").value;
  });
  $("plates").addEventListener("input", () => {
    $("plates-out").textContent = $("plates").value;
  });
  $("save-build").addEventListener("click", () => {
    if (!last) return;
    const user = getCurrentUser();
    saveBuildLocal({ title: last.title, pieces: last.result.report.pieces, source: last.source });
    renderSaved();
    $("save-note").textContent = user
      ? "Saved."
      : "Saved on this device. Sign-in to keep builds in an account is not available yet.";
  });
  $("login-stub").addEventListener("click", () => {
    $("save-note").textContent = getCurrentUser()
      ? "Signed in."
      : "Accounts are not hooked up yet. Saves stay on this device.";
    $("advanced").open = true;
  });
  }

main().catch((error) => {
  say("The parts catalog did not load.");
  $("progress").hidden = false;
  tech(String(error && error.message ? error.message : error));
});
