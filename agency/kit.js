// Press kit of an agency page as a PDF (Dragan 01.01.2027), made in the visitor's browser, so it is always up to date:
// cover, biography with links and latest sets, photos, tech rider with a drawing of the booth. jsPDF and the fonts (Manrope, Syne, both OFL)
// are loaded only when somebody asks for the PDF. Everything a DJ wrote is taken over word for word.
const A4 = { w: 210, h: 297 }, M = 18, BOTTOM = 276, RED = "#5c0a10", INK = "#1a0d0c", MUTE = "#6d5552", LINE = "#ead9d6", HOT = "#a3161d";
const PT = 25.4 / 72;
const ROWS = [["mixer", "Mixer"], ["monitors", "Monitoring"], ["media", "Media"], ["mic", "Microphone"], ["booth", "Booth"], ["soundcheck", "Sound check"], ["hospitality", "Hospitality"], ["travel", "Travel"], ["notes", "Notes"]];

let lib = null, fonts = null;
const loadLib = () => lib ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = new URL("lib/jspdf-4.2.1.umd.min.js", import.meta.url); s.onload = () => ok(window.jspdf.jsPDF); s.onerror = e => { lib = null; no(e); }; document.head.append(s); });
const b64 = buf => { const a = new Uint8Array(buf); let s = ""; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };
const loadFonts = () => fonts ||= Promise.all([["Manrope", "Regular", "normal"], ["Manrope", "Bold", "bold"], ["Syne", "ExtraBold", "normal"]].map(async ([f, w, style]) => {
  const r = await fetch(new URL(`fonts/${f}-${w}.ttf`, import.meta.url)); if (!r.ok) throw new Error("font " + r.status);
  return { file: `${f}-${w}.ttf`, name: f, style, data: b64(await r.arrayBuffer()) };
})).catch(e => { fonts = null; throw e; });

// a photo cut to the wanted shape as JPEG; the cut keeps the upper part, where the head is
// (without w and h: the whole photo). More than a cover needs is not put into the file: with 25 photos it still fits into a mail
async function picture(url, w, h, fade = false, max = 1600) {
  // no-store: the copy the page already shows was loaded without CORS and can't be read
  const r = await fetch(url, { mode: "cors", cache: "no-store" }); if (!r.ok) throw new Error("photo " + r.status);
  const img = await createImageBitmap(await r.blob()), c = document.createElement("canvas"), x = c.getContext("2d"), ratio = w ? w / h : img.width / img.height;
  const sw = Math.min(img.width, img.height * ratio), sh = sw / ratio, sx = (img.width - sw) / 2, sy = (img.height - sh) * .15;
  c.width = Math.min(max, Math.round(sw)); c.height = Math.round(c.width / ratio);
  x.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (fade) { const g = x.createLinearGradient(0, c.height * .76, 0, c.height); g.addColorStop(0, RED + "00"); g.addColorStop(1, RED); x.fillStyle = g; x.fillRect(0, c.height * .76, c.width, c.height * .24 + 1); }
  img.close?.(); return { src: c.toDataURL("image/jpeg", max < 1600 ? .82 : .88), ratio };
}

export async function makeKit(dj) {
  const [PDF, ff] = await Promise.all([loadLib(), loadFonts()]), doc = new PDF({ unit: "mm", format: "a4", compress: true });
  for (const f of ff) { doc.addFileToVFS(f.file, f.data); doc.addFont(f.file, f.name, f.style); }
  doc.setProperties({ title: `${dj.name} - Press kit`, author: dj.name, creator: "Stardust Agency" });
  const font = (name, style, size, color) => { doc.setFont(name, style); doc.setFontSize(size); doc.setTextColor(color); };
  const knows = s => { const m = doc.getFont().metadata; return [...s].every(c => c === "\u00a0" || c.codePointAt(0) < 0x10000 && m.characterToGlyph(c.codePointAt(0)) > 0); };
  const clean = s => String(s || "").replace(/\t/g, " ").replace(/[\u200b\ufeff]/g, "").replace(/\r/g, "");
  // Lines of a text. What our fonts can't write (emojis, Japanese, Arabic …) is drawn by the browser and placed as a picture.
  const measure = document.createElement("canvas").getContext("2d");
  const canvasFont = (size, px = size) => { const { fontName, fontStyle } = doc.getFont(); return `${fontName === "Syne" ? 800 : fontStyle === "bold" ? 700 : 400} ${px}px ${fontName}, system-ui, sans-serif`; };
  function lines(text, width) {
    const size = doc.getFontSize(), out = [];
    for (const para of clean(text).split("\n")) {
      if (!para.trim()) { out.push({ s: "" }); continue; }
      if (knows(para)) { out.push(...doc.splitTextToSize(para, width).map(s => ({ s }))); continue; }
      measure.font = canvasFont(size); const max = width / PT, fits = s => measure.measureText(s).width <= max; let line = "";
      for (const word of para.split(/(?<=\s)/)) {
        if (fits((line + word).trimEnd())) { line += word; continue; }
        if (line) out.push({ s: line.trimEnd(), pic: true });
        line = "";
        for (const ch of word) { if (line && !fits(line + ch)) { out.push({ s: line, pic: true }); line = ""; } line += ch; }
      }
      if (line.trim()) out.push({ s: line.trimEnd(), pic: true });
    }
    return out;
  }
  function put(l, x, y, color) {
    if (!l.s) return;
    if (!l.pic) { doc.text(l.s, x, y); return; }
    const size = doc.getFontSize(), k = 4, c = document.createElement("canvas"); measure.font = canvasFont(size);
    const w = measure.measureText(l.s).width + 4, h = size * 1.5; c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
    const g = c.getContext("2d"); g.font = canvasFont(size, size * k); g.fillStyle = color; g.textBaseline = "alphabetic"; g.fillText(l.s, 0, size * 1.1 * k);
    doc.addImage(c.toDataURL("image/png"), "PNG", x, y - size * 1.1 * PT, w * PT, h * PT);
  }
  let y = 0;
  const page = () => { doc.addPage(); y = M + 10; };
  const room = h => { if (y + h > BOTTOM) page(); };
  const head = s => { font("Syne", "normal", 30, INK); doc.text(s, M, y); y += 14; };
  const body = (text, x, width, size, style = "normal", color = INK, gap = 1.5) => { font("Manrope", style, size, color); const lh = size * gap * PT;
    for (const l of lines(text, width)) { room(lh); font("Manrope", style, size, color); put(l, x, y, color); y += l.s ? lh : lh * .6; } };

  // cover
  doc.setFillColor(RED); doc.rect(0, 0, A4.w, A4.h, "F");
  let failed = 0;
  if (dj.photos[0]) try { doc.addImage((await picture(dj.photos[0], 210, 210, true)).src, "JPEG", 0, 0, 210, 210); } catch (e) { console.error(e); failed++; }
  const rider = Object.keys(dj.rider).some(k => k !== "decks");
  let size = 52, name; do { font("Syne", "normal", size, "#ffffff"); name = lines(dj.name, A4.w - 2 * M); size -= 4; } while ((name.length > 2 || name.some(l => /\S/.test(l.s) && !l.pic && doc.getTextWidth(l.s) > A4.w - 2 * M)) && size > 16);
  const nh = doc.getFontSize() * 1.05 * PT; name.forEach((l, i) => put(l, M, 266 - (name.length - 1 - i) * nh, "#ffffff"));
  font("Manrope", "normal", 13, "#ffffff"); doc.text(rider ? "Press kit and tech rider" : "Press kit", M, 277);

  // biography, latest sets, links
  page(); if (dj.bio.trim()) { head("Biography"); body(dj.bio.trim(), M, A4.w - 2 * M, 11.5); y += 8; }
  const block = (title, list) => { if (!list.length) return; room(24); font("Manrope", "bold", 12, INK); doc.text(title, M, y); y += 7;
    for (const [a, b, url] of list) {
      font("Manrope", "normal", 10.5, INK); const l = lines(a, 110), h = l.length * 5.4 + 3; room(h); font("Manrope", "normal", 10.5, INK); l.forEach((z, i) => put(z, M, y + i * 5.4, INK));
      font("Manrope", "normal", 10.5, HOT); doc.textWithLink(b, A4.w - M - doc.getTextWidth(b), y, { url }); y += h - 2; doc.setDrawColor(LINE); doc.line(M, y - .8, A4.w - M, y - .8); y += 4.5;
    } y += 6; };
  block("Latest sets", dj.sets.map(s => [s.date ? `${s.title}\n${s.date}` : s.title, "Listen", s.url]));
  for (const [title, list, verb] of [["More mixes", dj.mixes, "Listen"], ["Videos", dj.videos, "Watch"]]) block(title, list.map(x => [`${x.title}\n${x.site}`, verb, x.url]));
  const short = u => { try { const s = decodeURIComponent(u).replace(/^https:\/\/(www\.)?/, "").replace(/\?.*$/, "").replace(/\/$/, ""); font("Manrope", "normal", 10.5, HOT); return s.length < 52 && knows(s) ? s : new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return "Open"; } };
  block("Online", dj.links.map(l => [l.label, short(l.url), l.url]));

  // all other photos, uncropped: rows as wide as the page, none higher than 90 mm
  const more = []; for (const u of dj.photos.slice(1)) try { more.push(await picture(u, 0, 0, false, 1200)); } catch (e) { console.error(e); failed++; }
  if (dj.photos.length && failed === dj.photos.length) throw new Error("no photo could be loaded");
  if (more.length) { page(); head("Photos"); const W = A4.w - 2 * M, G = 5;
    while (more.length) { const row = [more.shift()], high = () => (W - G * (row.length - 1)) / row.reduce((a, p) => a + p.ratio, 0); while (more.length && high() > 90) row.push(more.shift());
      const h = Math.min(90, high()); let x = M; room(h); for (const p of row) { doc.addImage(p.src, "JPEG", x, y, h * p.ratio, h); x += h * p.ratio + G; } y += h + G; } }

  if (rider) {
    page(); head("Tech rider"); booth(Math.min(4, Math.max(2, +dj.rider.decks || 2)));
    const row = (label, value) => { font("Manrope", "normal", 11, INK); const l = lines(value, 132), lh = 5.8; room(Math.min(l.length, 3) * lh + 5); font("Manrope", "bold", 11, INK); doc.text(label, M, y);
      for (const z of l) { room(lh); font("Manrope", "normal", 11, INK); put(z, M + 42, y, INK); y += lh; } y -= 1.6; doc.setDrawColor(LINE); doc.line(M, y, A4.w - M, y); y += 7; };
    if (dj.rider.players) row("Players", `${dj.rider.decks || 2} × ${dj.rider.players}`);
    for (const [k, label] of ROWS) if (dj.rider[k]) row(label, dj.rider[k]);
  }
  // players around the mixer, a monitor on each side
  function booth(n) {
    const top = y - 4, h = 58, pw = 24, mw = 26, gap = 4, left = Math.ceil(n / 2), total = n * pw + mw + n * gap; let x = (A4.w - total) / 2;
    doc.setFillColor(RED); doc.roundedRect(M, top, A4.w - 2 * M, h, 3, 3, "F"); doc.setDrawColor("#ffffff"); doc.setLineWidth(.5);
    const cap = (s, cx) => { font("Manrope", "normal", 8.5, "#ffffff"); doc.text(s, cx, top + 11, { align: "center" }); }, t = top + 15;
    for (let i = 0; i <= n; i++) {
      if (i === left) { doc.roundedRect(x, t, mw, 34, 1.5, 1.5); for (let c = 0; c < 4; c++) { const cx = x + 4.4 + c * 5.7; doc.circle(cx, t + 6, 1.5); doc.circle(cx, t + 12.5, 1.5); doc.line(cx, t + 19, cx, t + 30); doc.setFillColor("#ffb18a"); doc.rect(cx - 1.4, t + 21 + (c % 3) * 2, 2.8, 1.8, "F"); } cap("Mixer", x + mw / 2); x += mw + gap; }
      if (i < n) { doc.roundedRect(x, t, pw, 34, 1.5, 1.5); doc.rect(x + 4, t + 3, pw - 8, 6); doc.circle(x + pw / 2, t + 21, 8.5); cap(`Player ${i + 1}`, x + pw / 2); x += pw + gap; }
    }
    if (n < 4) for (const [mx, s] of [[M + 5, "Monitor L"], [A4.w - M - 19, "Monitor R"]]) { doc.rect(mx, t + 6, 14, 24); doc.circle(mx + 7, t + 12, 2); doc.circle(mx + 7, t + 21, 4.5); cap(s, mx + 7); }
    doc.setLineWidth(.2); y = top + h + 12;
  }
  for (let i = 2, n = doc.getNumberOfPages(); i <= n; i++) { doc.setPage(i); font("Manrope", "normal", 8.5, MUTE); doc.text("Stardust Agency", M, 286); const s = "Booking: " + dj.url.replace(/^https?:\/\//, ""); doc.textWithLink(s, A4.w - M - doc.getTextWidth(s), 286, { url: dj.url + "#book" }); }
  return doc.output("blob");
}
