// Folds every section of the admin page (Dragan 24.12.2026): only the bold headings show, a tap opens a section. What is still to
// do shows as a red number on the closed heading. Runs before app.js; app.js and its parts keep filling the same elements.
// - cards with an <h2> become foldable as they are, so forms, ids and listeners stay untouched
// - a form with several headings (guest mail texts) gets one foldable part per heading, its save button always shows
// - tabs with a single section (Protokoll, Fotos, Statistik) stay open: there is nothing else to look for there
const TODO = ["showsNew", "guestsNew", "guestsBooked", "donations", "tracksNew", "tracksOk", "tracksGone", "promoNew", "pushTodo", "wheelTodo"];
const css = document.createElement("style");
css.textContent = `
  .fold:not(.open)>:not(.foldHead){display:none!important}
  /* one look for every section head, foldable cards and <details> alike: same arrow, spacing and height */
  .foldHead,[data-panel] details.card>summary{display:flex;align-items:center;justify-content:flex-start;gap:12px!important;min-height:32px;margin:0;list-style:none;cursor:pointer;-webkit-user-select:none;user-select:none}
  [data-panel] details.card>summary::-webkit-details-marker{display:none}
  .foldHead::before,[data-panel] details.card>summary::before{content:"";flex:none;width:18px;height:18px;background:currentColor;clip-path:polygon(18% 4%,92% 50%,18% 96%)}
  .open>.foldHead::before,[data-panel] details.card[open]>summary::before{transform:rotate(90deg)}
  .foldHead h2,[data-panel] details.card>summary h2{display:block!important;flex:1;min-width:0}
  .fold.open>.foldHead,[data-panel] details.card[open]>summary{margin-bottom:14px}
  .tabs .n[hidden]{display:none} /* no empty or "0" bubble on a tab with nothing to do */
  [data-panel] .card h2{font-size:20px;font-weight:700;letter-spacing:-.01em;line-height:1.25;margin:0}
  [data-panel] .card.fold,[data-panel] details.card{margin:10px 0!important;padding:16px 18px}
  .fold:not(.open)>.foldHead .gsort{display:none}
  .fold .fold{border-top:1px solid var(--line);padding:14px 0}
  .foldN{flex:none;background:#b3261e;color:#fff;font-size:14px;font-weight:600;border-radius:99px;padding:2px 10px}
  .foldN[hidden]{display:none}`;
document.head.append(css);

const set = (box, on) => { box.classList.toggle("open", on); box.querySelector(":scope>.foldHead").setAttribute("aria-expanded", on); };
function fold(box, head) { // head: the direct child that stays visible
  head.classList.add("foldHead"); head.tabIndex = 0; head.setAttribute("role", "button");
  box.classList.add("fold"); set(box, false);
  const flip = e => { if (e.target.closest("button,a,input,select")) return; e.preventDefault(); delete box.dataset.auto; set(box, !box.classList.contains("open")); };
  head.addEventListener("click", flip);
  head.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") flip(e); });
}
const wrapHead = h2 => { const d = document.createElement("div"); h2.before(d); d.append(h2); return d; };

document.querySelector("#wheelTestCard").previousElementSibling.append(document.querySelector("#wheelTestCard")); // belongs to "Testbereich"
document.querySelectorAll("[data-panel]").forEach(panel => {
  const cards = [...panel.querySelectorAll(".card")].filter(c => c.querySelector(":scope>h2,:scope>.ghead>h2,:scope>summary h2"));
  if (cards.length < 2) return;
  cards.filter(c => c.tagName !== "DETAILS").forEach(card => {
    const parts = [...card.querySelectorAll(":scope>h2")];
    if (parts.length > 1) {
      const save = [...card.children].find(x => x.querySelector?.("button:not([type=button])")); // submit row: ends the last part
      parts.forEach(h2 => {
        const sec = document.createElement("div"); h2.before(sec); h2.removeAttribute("style");
        for (let n = h2; n && n !== save && (n === h2 || n.tagName !== "H2");) { const next = n.nextElementSibling; sec.append(n); n = next; }
        fold(sec, wrapHead(h2));
      });
      const title = document.createElement("div"); title.innerHTML = "<h2>Mail-Texte</h2>"; card.prepend(title); fold(card, title);
      return;
    }
    fold(card, card.querySelector(":scope>.ghead") || wrapHead(parts[0]));
  });
});

// red number on the closed heading: entries of a to-do list, without the grey "nothing here" line
TODO.forEach(id => {
  const list = document.getElementById(id), head = list?.closest(".fold")?.querySelector(":scope>.foldHead");
  if (!head) return;
  const n = document.createElement("span"); n.className = "foldN"; n.hidden = true; head.querySelector("h2").after(n);
  const count = () => { const c = [...list.children].filter(li => !li.classList.contains("mute")).length; n.hidden = !c; n.textContent = `${c} offen`; };
  new MutationObserver(count).observe(list, { childList: true }); count();
});

// the search above the tabs opens the sections with a hit and closes them again when it is cleared
const search = document.querySelector("#adminSearch");
const hits = () => {
  const q = search.value.trim();
  document.querySelectorAll("[data-panel] .fold").forEach(box => {
    const hit = q && box.querySelector(".list>li:not(.mute):not(.search-hide)");
    if (hit && !box.classList.contains("open")) { box.dataset.auto = 1; set(box, true); }
    else if (!hit && box.dataset.auto) { delete box.dataset.auto; set(box, false); }
  });
};
search.addEventListener("input", () => setTimeout(hits));

// jump links and form errors open what they point to
const reveal = el => { for (let b = el?.closest(".fold"); b; b = b.parentElement.closest(".fold")) set(b, true); };
document.querySelectorAll(".jump a").forEach(a => a.addEventListener("click", () => reveal(document.querySelector(a.getAttribute("href")))));
document.addEventListener("invalid", e => reveal(e.target), true);
