// The gift card as a picture (Dragan 27.12.2026), 1240 x 1748 px = A6 at 300 dpi: shown while buying (gift/gift.js), to
// download and print, and sent by email (scripts/gifts.py). With the giver's photo, or the ISR logo large when there is none.
import { t, LOC } from "./i18n.js?v=2";
import { DIR } from "../portal/i18n.js?v=13";

export const W = 1240, H = 1748;
export const eur = x => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR", minimumFractionDigits: 0 }).format(x);
const GOLD = "#f6c263", SOFT = "#cfc6b6", F = "Inter, 'Helvetica Neue', Arial, sans-serif";
let logo = null;
async function ready() {
  // a slow font server must not hold up the card or the payment
  await Promise.race([Promise.all(["200", "300", "500", "600"].map(w => document.fonts.load(`${w} 40px Inter`))).catch(() => {}), new Promise(ok => setTimeout(ok, 2000))]);
  if (!logo) { const i = new Image(); i.src = new URL("../img/logo-512.png", import.meta.url).href; await i.decode(); logo = i; }
}
// lines that fit the width; languages without spaces break between characters
function lines(x, text, width) {
  const words = s => [...new Intl.Segmenter(LOC, { granularity: "word" }).segment(s)].flatMap(p => x.measureText(p.segment).width > width ? [...p.segment] : [p.segment]);
  return text.split("\n").flatMap(p => { const out = []; let cur = "";
    for (const w of words(p.trim())) if (cur && x.measureText(cur + w).width > width && w.trim()) { out.push(cur.trim()); cur = w; } else cur += w;
    return [...out, cur.trim()]; });
}
// largest size at which the text needs at most `max` lines
function fit(x, text, font, size, min, width, max) {
  for (;; size -= 2) { x.font = font(size); const l = lines(x, text, width); if (l.length <= max || size <= min) return { l: l.slice(0, max), size }; }
}

// c: canvas; name, amount, from, message, photo (picture or null), code ("" when the card is emailed)
export async function drawCard(c, { name, amount, from, message, photo, code }) {
  await ready();
  c.width = W; c.height = H;
  const x = c.getContext("2d"), mid = W / 2, inner = W - 220;
  x.direction = DIR; x.textAlign = "center"; x.textBaseline = "alphabetic";
  x.fillStyle = "#12100e"; x.fillRect(0, 0, W, H);
  const glow = x.createRadialGradient(mid, 420, 60, mid, 420, 900); glow.addColorStop(0, "#3a2c14"); glow.addColorStop(1, "#12100e");
  x.fillStyle = glow; x.fillRect(0, 0, W, H);
  let y;
  if (photo) {
    // The top 700 px show it clearly, cut a little above the middle so faces stay in; the rest of a tall photo goes on below,
    // under a see-through dark block with the text (Dragan 27.12.2026)
    const w = W - 120, h = 700, k = Math.max(w / photo.width, h / photo.height), sw = w / k, sy = (photo.height - h / k) * .3;
    const sh = Math.min(photo.height - sy, (H - 120) / k), end = 60 + sh * k, dark = a => `rgba(18,16,14,${a})`;
    x.save(); x.beginPath(); x.roundRect(60, 60, w, H - 120, 34); x.clip();
    x.drawImage(photo, (photo.width - sw) / 2, sy, sw, sh, 60, 60, w, sh * k);
    const veil = x.createLinearGradient(0, 640, 0, 800); veil.addColorStop(0, dark(0)); veil.addColorStop(1, dark(.66));
    x.fillStyle = veil; x.fillRect(60, 640, w, H - 700);
    if (end < H - 61) { // a shorter photo fades out instead of ending in a hard line
      const out = x.createLinearGradient(0, Math.max(end - 420, 640), 0, end); out.addColorStop(0, dark(0)); out.addColorStop(1, dark(1));
      x.fillStyle = out; x.fillRect(60, 640, w, H - 700);
    }
    x.restore();
    x.fillStyle = "#12100e"; x.beginPath(); x.arc(mid, 760, 104, 0, 7); x.fill();
    x.drawImage(logo, mid - 92, 668, 184, 184); y = 925;
  } else { x.drawImage(logo, mid - 250, 140, 500, 500); y = 760; }
  x.strokeStyle = GOLD; x.lineWidth = 3; x.beginPath(); x.roundRect(60, 60, W - 120, H - 120, 34); x.stroke();
  if (photo) { x.shadowColor = "rgba(0,0,0,.85)"; x.shadowBlur = 14; } // text stays readable on bright photos
  x.fillStyle = SOFT; x.font = `500 32px ${F}`; x.fillText(t("Shop voucher"), mid, y);
  const n = fit(x, t("A gift for {name}", { name }), s => `300 ${s}px ${F}`, 76, 44, inner, 2);
  x.fillStyle = "#fff"; y += 28; for (const l of n.l) { y += n.size * 1.12; x.fillText(l, mid, y); }
  y += 172; x.fillStyle = GOLD; x.font = `200 150px ${F}`; x.fillText(eur(amount), mid, y);
  // the rest shares the space down to the code or the last line
  const end = code ? H - 330 : H - 150, sign = from ? 70 : 0;
  if (message) { let m; for (let size = 40; ; size -= 2) { m = fit(x, message, s => `300 ${s}px ${F}`, size, size, inner, 99); if (m.l.length * size * 1.38 <= end - sign - y - 50 || size <= 18) break; }
    x.fillStyle = "#f3efe8"; let my = y + 40 + Math.max(0, (end - sign - y - 60 - m.l.length * m.size * 1.38) / 2);
    for (const l of m.l) { my += m.size * 1.38; x.fillText(l, mid, my); } }
  if (from) { const f = fit(x, t("Gift from {name}", { name: from }), s => `500 ${s}px ${F}`, 38, 22, inner, 1); x.fillStyle = SOFT; x.fillText(f.l[0], mid, end - 10); }
  if (code) {
    x.beginPath(); x.roundRect(110, H - 290, W - 220, 110, 20);
    if (photo) { x.fillStyle = "rgba(18,16,14,.45)"; x.fill(); }
    x.fillStyle = "rgba(246,194,99,.12)"; x.fill();
    x.fillStyle = GOLD; x.direction = "ltr"; x.font = `600 52px ${F}`; x.fillText(code, mid, H - 217); x.direction = DIR;
    const h = fit(x, t("Enter this code in Mission Control under “Shop voucher”."), s => `300 ${s}px ${F}`, 28, 16, inner, 1); x.fillStyle = SOFT; x.fillText(h.l[0], mid, H - 130);
  }
  x.fillStyle = SOFT; x.font = `300 24px ${F}`; x.direction = "ltr"; x.fillText("ibizastardustradio.com", mid, H - 88);
}
