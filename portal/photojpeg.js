// Every photo a DJ uploads arrives as JPEG or PNG (Dragan 24.12.2026). iPhones save HEIC, which Radio King, Canva and most
// browsers can't use: the show of Andreas Fischer ran with a stranger's cover because of it. So HEIC (and WebP, AVIF, …) is
// turned into JPEG here, right when the photo is picked, and a file that is no readable photo is refused at once.
// JPEG and PNG files stay exactly as they are. What counts is the content of the file, not its name.
// Safari opens HEIC itself; for all other browsers ./heic/ does it (2 MB, loaded only then).
const MAX = 4096; // px of the longer side: a 12 MP iPhone photo keeps its full size, and iPhones can't draw more than 16.7 MP
const HEIF = /^(heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1)$/;

async function kind(file) {
  const b = new Uint8Array(await file.slice(0, 64).arrayBuffer()), s = (a, z) => String.fromCharCode(...b.slice(a, z));
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (s(1, 4) === "PNG") return "png";
  if (s(4, 8) === "ftyp") {
    const brands = [s(8, 12)]; for (let i = 16; i + 4 <= Math.min(64, b[2] * 256 + b[3]); i += 4) brands.push(s(i, i + 4));
    if (brands.includes("avif")) return "other";
    if (brands.some(x => HEIF.test(x))) return "heif";
  }
  return "other";
}
// a picture the browser can draw (already turned the right way), or an error
async function open(file) {
  try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) {}
  const u = URL.createObjectURL(file);
  try { return await new Promise((ok, no) => { const i = new Image(); i.onload = () => i.naturalWidth ? ok(i) : no(new Error("no photo")); i.onerror = () => no(new Error("no photo")); i.src = u; }); }
  finally { URL.revokeObjectURL(u); }
}
async function heic(file) {
  // started from a blob: guest.ibizastardustradio.com loads this module from the main site, and workers must be same-origin
  const at = f => new URL("./heic/" + f, import.meta.url).href;
  const u = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(at("worker.js?v=1"))});`], { type: "text/javascript" }));
  const w = new Worker(u);
  try {
    const r = await new Promise((ok, no) => {
      w.onmessage = e => e.data.error ? no(new Error(e.data.error)) : ok(e.data);
      w.onerror = e => no(new Error(e.message || "worker"));
      w.postMessage({ file, lib: at("libheif-bundle.js?v=1.23.7") });
    });
    const c = document.createElement("canvas"); c.width = r.width; c.height = r.height;
    c.getContext("2d").putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
    return c;
  } finally { w.terminate(); URL.revokeObjectURL(u); }
}
async function convert(file) {
  const k = await kind(file);
  let img;
  try { img = await open(file); } catch (e) { if (k !== "heif") throw e; img = await heic(file); }
  if (k === "jpeg" || k === "png") {
    if (img.close) img.close();
    const ext = k === "png" ? /\.png$/i : /\.jpe?g$/i, type = "image/" + k;
    return ext.test(file.name) && file.type === type ? file : new File([file], file.name.replace(/\.[^.]+$/, "") + (k === "png" ? ".png" : ".jpg"), { type });
  }
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, s = Math.min(1, MAX / Math.max(W, H));
  const c = document.createElement("canvas"); c.width = Math.round(W * s); c.height = Math.round(H * s);
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  if (img.close) img.close();
  const blob = await new Promise(r => c.toBlob(r, "image/jpeg", .94));
  if (!blob) throw new Error("no JPEG");
  return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}
// the photo as a JPEG or PNG file; throws when it can't be read. The same file is only converted once.
const done = new WeakMap();
export function toJpeg(file) {
  if (!done.has(file)) { const p = convert(file); done.set(file, p); p.catch(e => { console.warn("photo not readable", file.name, e); done.delete(file); }); }
  return done.get(file);
}
// Checks a photo field as soon as something is picked and says under it when the file can't be used.
// t: the page's translation, bad: the English error text
export async function pickPhoto(input, t, bad) {
  let m = input.nextElementSibling;
  if (!m || !m.hasAttribute("data-photomsg")) { m = document.createElement("p"); m.setAttribute("data-photomsg", ""); m.setAttribute("aria-live", "polite"); input.after(m); }
  const f = input.files[0], say = (text, cls = "") => { m.textContent = text; m.className = "msg " + cls; };
  if (!f) return say("");
  say(t("Checking \"{name}\"…", { name: f.name }));
  let ok = true;
  try { await toJpeg(f); } catch (e) { ok = false; }
  if (input.files[0] !== f) return; // another one was picked, or the form is sent already
  if (ok) return say("");
  input.value = ""; say(t(bad), "err");
}
