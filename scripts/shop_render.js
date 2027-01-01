// node shop_render.js names.json outdir : names.json = {id: name}; writes outdir/id.jpg, result.json {id: true|reason}. Prints only counts.
const { chromium } = require(process.env.PW || "playwright"), fs = require("fs"), path = require("path");
(async () => {
  const names = Object.entries(JSON.parse(fs.readFileSync(process.argv[2]))), out = process.argv[3], res = {}; fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(process.env.CI ? { channel: "chrome" } : {}), norm = s => s.replace(/O\u0338/g, "Ø").replace(/o\u0338/g, "ø").trim().split(/\s+/).join(" ");
  await Promise.all([0, 1, 2, 3].map(async () => {
    const p = await b.newPage({ viewport: { width: 1040, height: 936 } });
    await p.goto("http://127.0.0.1:8123/resident/merch/print.html?kind=x"); await p.addScriptTag({ path: path.join(__dirname, "shop_pics.js") }); await p.evaluate(() => start());
    for (let x; (x = names.pop());) {
      const [id, name] = x;
      try { const r = await p.evaluate(n => draw(n), name), same = r.texts.every(t => t === norm(name));
        if (r.ok && same) await p.screenshot({ path: `${out}/${id}.jpg`, type: "jpeg", quality: 82 });
        res[id] = r.ok && same ? true : same ? "does not fit" : "other text";
      } catch (e) { res[id] = "error " + e.message.slice(0, 80); }
    }
  }));
  await b.close(); fs.writeFileSync(out + "/result.json", JSON.stringify(res));
  const c = {}; Object.values(res).forEach(v => c[v] = (c[v] || 0) + 1); console.log("pictures", JSON.stringify(c));
})();
