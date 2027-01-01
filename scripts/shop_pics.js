// the picture in the mail "the ISR Shop is open": four articles of the shop with the resident's own DJ name and RESIDENT below it, as they are printed.
// Runs in the browser on resident/merch/print.html; returns the texts drawn and whether all of them lie inside their picture.
window.start = async () => { window.M = await import("/resident/merch-art.js"); await M.loadFont(); document.head.insertAdjacentHTML("beforeend", "<style>body{margin:0!important;background:#16130f!important;overflow:hidden!important;display:grid!important;grid-template-columns:1fr 1fr;gap:16px;width:1040px;height:936px}.b{background:#fff;border-radius:24px;display:flex;align-items:center;justify-content:center;overflow:hidden}</style>"); };
window.draw = async name => {
  document.body.innerHTML = [["oversized", "black", 500, 660, 60], ["sweatshirt", "navy", 500, 660, 60], ["cap", "black", 420, 445, 0], ["case", "black", 420, 450, 0]].map(([k, c, h, w, y]) =>
    `<div class="b" style="height:${h}px"><div style="flex:none;width:${w}px;margin-top:${y}px">${M.preview(k, c, name)}</div></div>`).join("");
  await Promise.all([...document.querySelectorAll("image")].map(im => { const x = new Image(); x.src = im.href.baseVal; return x.decode(); }));
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const b = [...document.querySelectorAll(".b")];
  return { ok: b.length === 4 && b.every(d => { const o = d.getBoundingClientRect(), t = [...d.querySelectorAll("text")]; return t.length && t.every(e => { const r = e.getBoundingClientRect(); return r.width > 5 && r.left > o.left + 8 && r.right < o.right - 8 && r.bottom < o.bottom - 8; }); }),
    texts: b.map(d => [...d.querySelectorAll("text")].map(e => e.textContent).join(" ")) };
};
