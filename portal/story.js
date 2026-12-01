// Instagram story picture (1080 × 1920) a DJ can post after a set: "87 reactions to my set on Ibiza Stardust Radio".
// Drawn in the browser on a canvas, so nothing is uploaded anywhere. Used by the guest recap page and the resident inbox.
const W = 1080, H = 1920, GOLD = "#fbbe48";

const loadImg = src => new Promise(ok => { if (!src) return ok(null); const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

function wrap(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/), lines = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? cur + " " + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  if (lines.length === maxLines && words.join(" ") !== lines.join(" ")) lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + " …";
  return lines;
}

// { name, big: "87", label: "reactions to my set", when: "Sat 28 Nov 2026", quote: {n, m} | null, logo: "../img/logo-512.png", photo }
export async function storyImage({ name, big, label, when = "", quote = null, logo, photo = "" }) {
  try { await Promise.all(["200", "300", "500"].map(w => document.fonts.load(`${w} 40px Inter`))); } catch (e) {}
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  // background: night sky with a warm glow behind the logo
  x.fillStyle = "#0c0b0a"; x.fillRect(0, 0, W, H);
  let g = x.createRadialGradient(W / 2, 520, 40, W / 2, 520, 900);
  g.addColorStop(0, "rgba(251,190,72,.30)"); g.addColorStop(.45, "rgba(242,196,176,.08)"); g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) { // stardust
    const sx = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * W, sy = (Math.sin(i * 78.233) * 12543.123 % 1 + 1) % 1 * H, r = 1 + (i % 3);
    x.fillStyle = `rgba(255,236,200,${.12 + (i % 5) * .06})`; x.beginPath(); x.arc(sx, sy, r, 0, 7); x.fill();
  }
  const [lg, ph] = await Promise.all([loadImg(logo), loadImg(photo)]);
  // logo or DJ photo in a glowing circle
  const cx = W / 2, cy = 470, R = 190;
  x.save(); x.shadowColor = "rgba(251,190,72,.55)"; x.shadowBlur = 60; x.fillStyle = "#16130f"; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill(); x.restore();
  x.save(); x.beginPath(); x.arc(cx, cy, R - 6, 0, 7); x.clip();
  const pic = ph || lg;
  if (pic) { const k = Math.max((2 * R) / pic.width, (2 * R) / pic.height); x.drawImage(pic, cx - pic.width * k / 2, cy - pic.height * k / 2, pic.width * k, pic.height * k); }
  x.restore();
  x.strokeStyle = "rgba(251,190,72,.6)"; x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.stroke();

  x.textAlign = "center"; x.fillStyle = "#fff";
  x.font = "500 34px Inter, Helvetica, Arial, sans-serif"; x.fillStyle = GOLD;
  x.fillText("IBIZA STARDUST RADIO", cx, 760);
  x.fillStyle = "#fff"; x.font = "200 76px Inter, Helvetica, Arial, sans-serif";
  wrap(x, name, W - 160, 2).forEach((l, i) => x.fillText(l, cx, 860 + i * 84));
  x.font = "200 300px Inter, Helvetica, Arial, sans-serif"; x.fillStyle = GOLD;
  x.fillText(big, cx, 1250);
  x.fillStyle = "#e9e4dc"; x.font = "300 50px Inter, Helvetica, Arial, sans-serif";
  wrap(x, label, W - 200, 2).forEach((l, i) => x.fillText(l, cx, 1340 + i * 62));
  if (quote && quote.m) {
    x.font = "300 italic 40px Inter, Helvetica, Arial, sans-serif"; x.fillStyle = "#cfc8bd";
    const ls = wrap(x, "“" + quote.m + "”", W - 220, 3);
    ls.forEach((l, i) => x.fillText(l, cx, 1500 + i * 54));
    x.font = "400 30px Inter, Helvetica, Arial, sans-serif"; x.fillStyle = "#8d857a";
    x.fillText("— " + quote.n, cx, 1500 + ls.length * 54 + 16);
  }
  x.fillStyle = "#8d857a"; x.font = "400 32px Inter, Helvetica, Arial, sans-serif";
  if (when) x.fillText(when, cx, 1780);
  x.fillStyle = GOLD; x.font = "500 36px Inter, Helvetica, Arial, sans-serif";
  x.fillText("@ibizastardustradio", cx, 1840);
  return new Promise(ok => c.toBlob(b => ok(b), "image/png"));
}

// phones: the share sheet (straight into Instagram); computers: download the PNG
export async function shareOrSave(blob, filename) {
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file] }); return "shared"; } catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "saved";
}
