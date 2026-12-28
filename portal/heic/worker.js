// Reads an iPhone photo (HEIC/HEIF) for browsers that can't (Chrome, Edge and Firefox on Android and Windows), see ../photojpeg.js.
// libheif-bundle.js is libheif-js 1.23.7 (LGPL-3.0, see LICENSE, https://github.com/catdad-experiments/libheif-js), unchanged.
// Runs in a worker, so the page (and a running upload) doesn't freeze, and the memory is free again afterwards.
// Turning and mirroring is done by libheif. Colours are not: iPhones save Display P3, so they are converted to sRGB here,
// otherwise skin looks pale on the poster and in Radio King.

// linear RGB of the photo -> XYZ (D50, as in ICC profiles) -> linear sRGB
const XYZ_SRGB = [3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.0334540, 0.0719453, -0.2289914, 1.4052427];
const P3_XYZ = [0.5151, 0.2920, 0.1571, 0.2412, 0.6922, 0.0666, -0.0011, 0.0419, 0.7841];
const srgbLin = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
const mul = (a, b) => a.map((_, i) => { const r = i - i % 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });

// tone curve of an ICC profile ("para" or "curv") as a function 0..1 -> 0..1
function curve(v, o) {
  const kind = v.getUint32(o), s = p => v.getInt32(p) / 65536;
  if (kind === 0x70617261) { // para
    const f = v.getUint16(o + 8), n = [1, 3, 4, 5, 7][f], p = []; if (!n) return null;
    for (let i = 0; i < n; i++) p.push(s(o + 12 + i * 4));
    const [g, a = 1, b = 0, c = 0, d = 0, e = 0, ff = 0] = p;
    if (f === 0) return x => x ** g;
    if (f === 1) return x => x >= -b / a ? (a * x + b) ** g : 0;
    if (f === 2) return x => x >= -b / a ? (a * x + b) ** g + c : c;
    return x => x >= d ? (a * x + b) ** g + e : c * x + ff;
  }
  if (kind === 0x63757276) { // curv
    const n = v.getUint32(o + 8);
    if (n === 0) return x => x;
    if (n === 1) { const g = v.getUint16(o + 12) / 256; return x => x ** g; }
    return x => { const p = x * (n - 1), i = Math.min(n - 2, Math.floor(p)), y = k => v.getUint16(o + 12 + k * 2) / 65535; return y(i) + (y(i + 1) - y(i)) * (p - i); };
  }
  return null;
}
// { m, tone } of an RGB matrix profile, or null
function icc(v) {
  if (v.byteLength < 132 || v.getUint32(16) !== 0x52474220) return null; // "RGB "
  const tag = {};
  for (let i = 0, n = Math.min(100, v.getUint32(128)); i < n; i++) tag[v.getUint32(132 + i * 12)] = v.getUint32(136 + i * 12);
  const xyz = [0x7258595a, 0x6758595a, 0x6258595a].map(k => tag[k]), trc = [0x72545243, 0x67545243, 0x62545243].map(k => tag[k]); // rXYZ…, rTRC…
  if ([...xyz, ...trc].some(x => !x)) return null;
  const tone = trc.map(o => curve(v, o)); if (tone.some(x => !x)) return null;
  return { m: [0, 1, 2].flatMap(row => xyz.map(o => v.getInt32(o + 8 + row * 4) / 65536)), tone };
}
// the colour information of the photo: the first "colr" box that says something usable
function colours(u) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let p3 = null;
  for (let i = 4; i < u.length - 12; i++) {
    if (u[i] !== 0x63 || v.getUint32(i) !== 0x636f6c72) continue; // "colr"
    const size = v.getUint32(i - 4), kind = v.getUint32(i + 4);
    if (size < 19 || i - 4 + size > u.length) continue;
    if (kind === 0x70726f66 || kind === 0x72494343) { // prof, rICC
      try { const p = icc(new DataView(u.buffer, u.byteOffset + i + 8, size - 12)); if (p) return p; } catch (e) {}
    } else if (kind === 0x6e636c78) { // nclx
      const primaries = v.getUint16(i + 8), transfer = v.getUint16(i + 10);
      if (transfer === 16 || transfer === 18) throw new Error("HDR photo"); // would come out grey
      if (primaries === 12) p3 = p3 || { m: P3_XYZ, tone: [srgbLin, srgbLin, srgbLin] };
    }
  }
  return p3;
}
function toSrgb(d, c) {
  const m = mul(XYZ_SRGB, c.m);
  if (m.every((x, i) => Math.abs(x - (i % 4 ? 0 : 1)) < 0.004)) return; // it is sRGB already
  const L = c.tone.map(f => Float32Array.from({ length: 256 }, (_, i) => f(i / 255)));
  const N = 4095, out = Uint8Array.from({ length: N + 1 }, (_, i) => { const x = i / N; return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); });
  const [lr, lg, lb] = L, [a, b, c1, d1, e, f, g, h, k] = m;
  const q = x => out[x <= 0 ? 0 : x >= 1 ? N : (x * N + 0.5) | 0];
  for (let i = 0; i < d.length; i += 4) {
    const r = lr[d[i]], gr = lg[d[i + 1]], bl = lb[d[i + 2]];
    d[i] = q(a * r + b * gr + c1 * bl); d[i + 1] = q(d1 * r + e * gr + f * bl); d[i + 2] = q(g * r + h * gr + k * bl);
  }
}
self.onmessage = async e => {
  try {
    importScripts(e.data.lib);
    const u = new Uint8Array(await e.data.file.arrayBuffer());
    const col = colours(u);
    const lib = await self.libheif(), list = new lib.HeifDecoder().decode(u);
    if (!list.length) throw new Error("no picture in the file");
    const img = list.find(x => x.is_primary && x.is_primary()) || list[0], width = img.get_width(), height = img.get_height();
    const data = new Uint8ClampedArray(width * height * 4);
    await new Promise((ok, no) => img.display({ data, width, height }, r => r ? ok() : no(new Error("picture can't be decoded"))));
    if (col) toSrgb(data, col);
    self.postMessage({ data, width, height }, [data.buffer]);
  } catch (err) { self.postMessage({ error: String(err && err.message || err) }); }
};
