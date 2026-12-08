/** Browser calls to xAI and fal.ai. Keys are passed in and never stored here. */

import { XAI_IMAGE_MODEL } from "../config/plans.js";
import { parseGlb, colorizeGlbTexture } from "./glb.js";

export class ProviderError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

function joinProxy(proxy, target) {
  const base = String(proxy || "").trim().replace(/\/$/, "");
  if (!base) return target;
  return `${base}/proxy?url=${encodeURIComponent(target)}`;
}

async function readError(response) {
  try {
    const data = await response.json();
    return data.error?.message || data.detail || data.message || response.statusText;
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

export function buildImagePrompt(idea, extra, pro) {
  const base = [idea, extra].filter(Boolean).join("\n\n");
  if (pro && extra) {
    return `${base}\n\nSingle object, centered, plain background, no text, no logo.`;
  }
  return `${base}\n\nCute toy, one object, centered, plain background, bright colors, no text.`;
}

export async function generateImage({ prompt, apiKey, proxy, model }) {
  const url = joinProxy(proxy, "https://api.x.ai/v1/images/generations");
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: model || XAI_IMAGE_MODEL,
        prompt,
        n: 1,
        response_format: "b64_json",
        aspect_ratio: "1:1",
      }),
    });
  } catch {
    throw new ProviderError(
      "The browser blocked the picture request. A grown-up can turn on the local proxy in Advanced.",
      "cors"
    );
  }
  if (!response.ok) {
    throw new ProviderError(await readError(response), "http");
  }
  const data = await response.json();
  const item = data.data && data.data[0];
  if (!item) throw new ProviderError("The picture service sent an empty answer.", "http");
  if (item.b64_json) return `data:image/png;base64,${item.b64_json}`;
  if (item.url) return item.url;
  throw new ProviderError("The picture service did not return an image.", "http");
}

function findMeshUrl(value, depth) {
  if (!value || depth > 6) return null;
  if (typeof value === "string" && /^https?:/i.test(value) && /\.(glb|gltf|obj)(\?|$)/i.test(value)) return value;
  if (typeof value !== "object") return null;
  if (typeof value.url === "string" && /\.(glb|gltf|obj)(\?|$)/i.test(value.url)) return value.url;
  for (const key of ["model_mesh", "mesh", "model_glb", "model"]) {
    if (value[key]) {
      const found = findMeshUrl(value[key], depth + 1);
      if (found) return found;
    }
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findMeshUrl(item, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

export async function imageToMesh({ imageUrl, apiKey, proxy, modelId, onTick }) {
  const headers = { Authorization: `Key ${apiKey}`, "Content-Type": "application/json" };
  const endpoint = `https://queue.fal.run/${modelId}`;
  const body = { image_url: imageUrl, output_format: "glb" };
  if (modelId.includes("triposr")) {
    body.do_remove_background = true;
    body.mc_resolution = 96;
    body.foreground_ratio = 0.9;
  }
  let submit;
  try {
    submit = await fetch(joinProxy(proxy, endpoint), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    throw new ProviderError(
      "The browser blocked the shape request. A grown-up can turn on the local proxy in Advanced.",
      "cors"
    );
  }
  if (!submit.ok) throw new ProviderError(await readError(submit), "http");
  const queued = await submit.json();
  const statusUrl = queued.status_url;
  const responseUrl = queued.response_url;
  if (!statusUrl || !responseUrl) throw new ProviderError("The shape service did not start.", "http");
  let last = queued;
  for (let i = 0; i < 90; i++) {
    if (last.status === "COMPLETED") break;
    if (last.status === "FAILED" || last.error) {
      throw new ProviderError("The shape service could not finish.", "http");
    }
    if (onTick) onTick(last.status || "working");
    await new Promise((resolve) => setTimeout(resolve, 2000));
    let poll;
    try {
      poll = await fetch(joinProxy(proxy, statusUrl), { headers: { Authorization: headers.Authorization } });
    } catch {
      throw new ProviderError("The browser lost the shape request.", "cors");
    }
    if (!poll.ok) throw new ProviderError(await readError(poll), "http");
    last = await poll.json();
  }
  if (last.status !== "COMPLETED") throw new ProviderError("The shape took too long.", "http");
  let resultRes;
  try {
    resultRes = await fetch(joinProxy(proxy, responseUrl), { headers: { Authorization: headers.Authorization } });
  } catch {
    throw new ProviderError("The browser blocked the finished shape.", "cors");
  }
  if (!resultRes.ok) throw new ProviderError(await readError(resultRes), "http");
  const result = await resultRes.json();
  const meshUrl = findMeshUrl(result, 0);
  if (!meshUrl) throw new ProviderError("The shape service did not return a model file.", "http");
  let fileRes;
  try {
    fileRes = await fetch(joinProxy(proxy, meshUrl));
  } catch {
    throw new ProviderError(
      "The model file was blocked by the browser. The proxy must allow the file host.",
      "cors"
    );
  }
  if (!fileRes.ok) throw new ProviderError("The model file did not download.", "http");
  const buffer = await fileRes.arrayBuffer();
  if (/\.obj(\?|$)/i.test(meshUrl)) {
    const text = new TextDecoder().decode(buffer);
    const { parseObj } = await import("./mesh.js");
    return parseObj(text, "");
  }
  const mesh = parseGlb(buffer);
  try {
    return await colorizeGlbTexture(buffer, mesh);
  } catch {
    return mesh;
  }
}

export function pixelsFromImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 96;
      canvas.height = 96;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 96, 96);
      ctx.drawImage(img, 0, 0, 96, 96);
      resolve({ w: 96, h: 96, data: ctx.getImageData(0, 0, 96, 96).data });
    };
    img.onerror = () => reject(new Error("picture"));
    img.src = src;
  });
}

export function shrinkDataUrl(src, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.86));
    };
    img.onerror = () => reject(new Error("picture"));
    img.src = src;
  });
}
