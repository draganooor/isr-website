// Admin tab "Statistik": the Plausible dashboard of ibizastardustradio.com, embedded through a Plausible shared link.
// The link gives read access to the stats, so it lives in Firestore adminconfig/plausible (admins only), not in this repo.
import { db, fsM, $, esc, setMsg, niceError } from "../portal/fb.js";

const REF = fsM.doc(db, "adminconfig", "plausible");
const embed = link => {
  const u = new URL(link);
  u.searchParams.set("embed", "true"); u.searchParams.set("theme", "light"); u.searchParams.set("background", "transparent");
  return u.href;
};

export function startStats(unsub) {
  unsub.push(fsM.onSnapshot(REF, d => {
    const link = d.exists() ? d.data().link : "";
    $("#statsSet").open = !link;
    $("#statsLink").value = link || "";
    $("#statsFrame").innerHTML = link
      ? `<iframe src="${esc(embed(link))}" title="Website-Statistik" loading="lazy" scrolling="no" style="width:1px;min-width:100%;height:1700px;border:0;border-radius:12px"></iframe>`
      : `<p class="mute">Noch kein Freigabe-Link gespeichert (siehe unten).</p>`;
  }, err => setMsg($("#statsMsg"), niceError(err), "err")));
}

$("#statsForm").addEventListener("submit", async e => {
  e.preventDefault();
  const link = $("#statsLink").value.trim();
  if (!/^https:\/\/plausible\.io\/share\/[^?]+\?auth=[\w-]+/.test(link)) return setMsg($("#statsMsg"), "Das ist kein Plausible-Freigabe-Link (https://plausible.io/share/…?auth=…).", "err");
  try { await fsM.setDoc(REF, { link }); setMsg($("#statsMsg"), "Gespeichert ✓", "ok"); }
  catch (err) { setMsg($("#statsMsg"), niceError(err), "err"); }
});
