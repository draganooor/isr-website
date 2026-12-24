// Checks a photo right when a resident picks it under "Your page" (Dragan 16.12.2026: "reject photos already on upload").
// Posters need a real, sharp portrait with the whole head (Dragan 14.12.2026). Here we only refuse the clear cases:
// - too small for a poster (shorter side under 1000 px),
// - no face found at all (logo, artwork, cover, landscape, photo from behind),
// - the face runs into the top edge (head cut off),
// - the face is very blurry.
// Everything else goes through; scripts/photo_quality.py looks at every photo again afterwards and ISR decides the unsure ones.
// Face finder: MediaPipe BlazeFace (Apache 2.0), files in portal/facecheck/, loaded only when a photo is picked.
// The photo comes here after portal/photojpeg.js (HEIC is a JPEG by then). If the check can't run (old browser), it is accepted.
const BASE = new URL("./facecheck/", import.meta.url).href;
export const MIN_SIDE = 1000; // px of the shorter side (the poster is 1080 wide)
let det = null;
async function detector() {
  if (det) return det;
  const { FaceDetector, FilesetResolver } = await import(BASE + "vision_bundle.mjs");
  const fs = await FilesetResolver.forVisionTasks(BASE.replace(/\/$/, ""));
  fs.wasmLoaderPath = BASE + "vision_wasm_internal.js"; fs.wasmBinaryPath = BASE + "vision_wasm_internal.wasm";
  det = await FaceDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: BASE + "blaze_face_short_range.tflite" }, runningMode: "IMAGE", minDetectionConfidence: 0.35 });
  return det;
}
function canvasOf(img, max) {
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c;
}
// variance of the Laplacian on the face, scaled to 128 px face height (same measure as scripts/photo_quality.py)
function sharpness(img, b) {
  const s = 128 / b.height, w = Math.max(8, Math.round(b.width * s)), h = 128;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, b.originX, b.originY, b.width, b.height, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  let n = 0, sum = 0, sq = 0;
  for (let y = 1; y < h - 1; y++) for (let x0 = 1; x0 < w - 1; x0++) {
    const i = y * w + x0, l = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i];
    n++; sum += l; sq += l * l;
  }
  return n ? sq / n - (sum / n) ** 2 : 0;
}
// returns { ok: true } or { ok: false, reason: "small" | "noface" | "cut" | "blurry" }
export async function checkPhoto(file) {
  let img;
  try { img = await createImageBitmap(file); } catch (e) { return { ok: true, unchecked: true }; }
  if (Math.min(img.width, img.height) < MIN_SIDE) return { ok: false, reason: "small", w: img.width, h: img.height };
  let d;
  try { d = await detector(); } catch (e) { console.warn("photo check unavailable", e); return { ok: true, unchecked: true }; }
  // BlazeFace (short range) finds big faces best on a small copy and smaller ones on a bigger copy
  let best = null;
  for (const max of [640, 320, 1280]) {
    const c = canvasOf(img, max), k = img.width / c.width;
    for (const f of d.detect(c).detections || []) {
      const b = f.boundingBox, score = f.categories?.[0]?.score || 0;
      if (b.height < 0.04 * c.height) continue; // tiny faces in the background
      const box = { originX: b.originX * k, originY: b.originY * k, width: b.width * k, height: b.height * k };
      if (!best || box.width * box.height > best.width * best.height) best = { ...box, score };
    }
    if (best) break;
  }
  if (!best) return { ok: false, reason: "noface" };
  if (best.originY < 0.01 * img.height) return { ok: false, reason: "cut" };
  const b = { originX: Math.max(0, best.originX), originY: Math.max(0, best.originY), width: Math.min(best.width, img.width - Math.max(0, best.originX)), height: Math.min(best.height, img.height - Math.max(0, best.originY)) };
  const sharp = sharpness(img, b);
  if (sharp < 15) return { ok: false, reason: "blurry", sharp };
  return { ok: true, sharp, face: best.height / img.height };
}
