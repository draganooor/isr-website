// Admin tab "Statistik": the Plausible dashboard of ibizastardustradio.com, embedded through a Plausible shared link.
// The link gives read access to the stats, so it lives in Firestore adminconfig/plausible (admins only), not in this repo.
import { db, fsM, $, esc, setMsg, niceError } from "../portal/fb.js";

const REF = fsM.doc(db, "adminconfig", "plausible");
const embed = link => {
  const u = new URL(link);
  u.searchParams.set("embed", "true"); u.searchParams.set("theme", "light"); u.searchParams.set("background", "transparent");
  return u.href;
};

let LINK = "";
function draw() {
  const box = $("#statsFrame");
  if (!LINK) { box.innerHTML = `<p class="mute">Noch kein Freigabe-Link gespeichert (siehe unten).</p>`; return; }
  // draw only while the tab is visible: some browsers (iPhone Safari) never load an iframe created inside a hidden panel
  if (box.closest("[data-panel]").classList.contains("hidden") || box.dataset.src === LINK) return;
  box.dataset.src = LINK;
  box.innerHTML = `<p class="small"><a href="${esc(LINK)}" target="_blank" rel="noopener">Dashboard im neuen Tab öffnen ↗</a></p>
    <iframe src="${esc(embed(LINK))}" title="Website-Statistik" style="width:1px;min-width:100%;height:2400px;border:0;border-radius:12px"></iframe>`;
}

export function startStats(unsub) {
  unsub.push(fsM.onSnapshot(REF, d => {
    LINK = d.exists() ? d.data().link || "" : "";
    $("#statsSet").open = !LINK;
    $("#statsLink").value = LINK;
    delete $("#statsFrame").dataset.src;
    draw();
  }, err => { $("#statsFrame").innerHTML = `<p class="msg err">Statistik-Link konnte nicht geladen werden: ${esc(niceError(err))}</p>`; }));
  document.querySelector('[data-tab="stats"]').addEventListener("click", () => setTimeout(draw));
}

$("#statsForm").addEventListener("submit", async e => {
  e.preventDefault();
  const link = $("#statsLink").value.trim();
  if (!/^https:\/\/plausible\.io\/share\/[^?]+\?auth=[\w-]+/.test(link)) return setMsg($("#statsMsg"), "Das ist kein Plausible-Freigabe-Link (https://plausible.io/share/…?auth=…).", "err");
  try { await fsM.setDoc(REF, { link }); setMsg($("#statsMsg"), "Gespeichert ✓", "ok"); }
  catch (err) { setMsg($("#statsMsg"), niceError(err), "err"); }
});
