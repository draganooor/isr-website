// Box at the top of the admin (Dragan 19.12.2026): how many have signed in to Mission Control so far, live.
// "Signed in" = the login has at least one entry of kind "login" in activity/ (portal/activity.js writes one on every
// sign-in with a password; scripts/activity_auth.py added the last sign-in of everyone from before the log existed).
// Residents = logins in access/ that are no guest DJ, no test login and not locked (locked ones are left out).
import { db, fsM, $, esc } from "../portal/fb.js";

const LAUNCH = Date.parse("2026-12-17T19:00:00Z"); // switch to Mission Control, Thu 17.12.2026 20:00 Ibiza time
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });
const ms = t => t?.toMillis ? t.toMillis() : 0;
let ACC = null, FIRST = null, PHONE = null;

function draw() {
  const box = $("#signups");
  if (!ACC || !FIRST) return;
  const res = ACC.filter(a => a.role !== "guest" && !a.test && !a.disabled);
  const sent = a => a.via === "submission" && !a.bookKey; // area right after the submission (guest/app.js), no accepted mix opened yet
  const gst = ACC.filter(a => a.role === "guest" && !a.test && !a.disabled && !sent(a)), app = ACC.filter(a => a.role === "guest" && !a.test && !a.disabled && sent(a));
  const inRes = res.filter(a => FIRST[a.id]), inGst = gst.filter(a => FIRST[a.id]);
  const never = res.filter(a => !FIRST[a.id]).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const today = day.format(Date.now());
  const newToday = inRes.filter(a => day.format(FIRST[a.id]) === today).length;
  const sinceLaunch = inRes.filter(a => FIRST[a.id] >= LAUNCH).length;
  // Android or iPhone (portal/phone.js), only residents counted above
  const names = l => l.map(a => esc(a.name || a.email || a.slug || a.id)).join(" · ") || "–";
  const byName = [...res].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const and = byName.filter(a => PHONE?.[a.id]?.phone === "android"), ios = byName.filter(a => PHONE?.[a.id]?.phone === "ios"), inApp = byName.filter(a => PHONE?.[a.id]?.app);
  const pct = res.length ? Math.round(inRes.length / res.length * 100) : 0;
  box.innerHTML = `<div class="suTop"><b>Mission Control:</b> <b class="suBig">${inRes.length}</b> von ${res.length} Residents eingeloggt (${pct} %)
    · ${inGst.length} Gast-DJ${inGst.length === 1 ? "" : "s"} · ${app.length} mit Bereich nach der Einreichung · heute neu: ${newToday} · erstmals seit der Umstellung am 17.12.: ${sinceLaunch}</div>
    <div class="suBar"><span style="width:${pct}%"></span></div>
    <details><summary class="small">${never.length} Residents noch nie eingeloggt</summary>
    <p class="small mute">${never.map(a => esc(a.name || a.email || a.slug || a.id)).join(" · ") || "–"}</p></details>
    ${PHONE ? `<details><summary class="small">Handys: ${and.length} Android · ${ios.length} iPhone · ${res.length - and.length - ios.length} noch offen · ${inApp.length} in der neuen App eingeloggt</summary>
    <p class="small mute"><b>Android:</b> ${names(and)}</p><p class="small mute"><b>iPhone:</b> ${names(ios)}</p><p class="small mute"><b>In der neuen App eingeloggt:</b> ${names(inApp)}</p></details>` : ""}`;
}

// onFirst gets {uid: time of the first sign-in} for the residents list (admin/residents.js)
export function startSignups(unsub, onFirst) {
  $("#signups").hidden = false;
  unsub.push(fsM.onSnapshot(fsM.collection(db, "access"), s => { ACC = s.docs.map(d => ({ id: d.id, ...d.data() })); draw(); },
    () => { $("#signups").hidden = true; }));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "activity"), fsM.where("kind", "==", "login")), s => {
    const f = {};
    for (const d of s.docs) { const x = d.data(), t = ms(x.t); if (x.uid && t && (!f[x.uid] || t < f[x.uid])) f[x.uid] = t; }
    FIRST = f; draw(); onFirst?.(f);
  }, () => { $("#signups").hidden = true; }));
  unsub.push(fsM.onSnapshot(fsM.collection(db, "residentPhone"), s => { PHONE = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); draw(); }, () => {}));
  // "heute neu" turns over at midnight Ibiza time even when nothing else changes
  const tick = setInterval(draw, 60e3); unsub.push(() => clearInterval(tick));
}
