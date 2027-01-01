// Admin tab "Tracks": residents' tracks for the daily rotation (tab "Your Tracks" in the resident area).
// Annehmen = acceptance mail to the resident, the track waits for Radio King (folder "Music" = daily rotation) and is copied to
// the Drive folder "RE Rotation Tracks" with a row in its sheet (scripts/archive_drive.py). Ablehnen = no mail, files deleted.
// The calendar sync notes every play (shown to the resident in "Your Tracks") and takes the tracks out once the resident's access ends (scripts/track_plays.py).
import { db, st, fsM, stM, $, esc, mb, setMsg, niceError } from "../portal/fb.js";
import { TRACK_MAIL, trackAcceptMail } from "../portal/track-mail.js?v=8";
import { queueMail } from "../portal/mail-queue.js?v=12";
import { untranslated } from "../portal/mail-text.js?v=3";

const SITE = new URL("../", location.href).href;
const fmtTs = t => t?.toDate ? t.toDate().toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const url = path => stM.getDownloadURL(stM.ref(st, path));
const FIELDS = ["acceptSubject", "acceptText"];
let T = {}, MAILCFG = {};

const drop = async (...paths) => {
  for (const p of paths.filter(Boolean)) await stM.deleteObject(stM.ref(st, p)).catch(err => { if (err.code !== "storage/object-not-found") throw err; });
};

function item(x, actions, extra = "") {
  return `<li><div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap">
    <img alt="" data-timg="${esc(x.id)}" style="width:96px;height:96px;border-radius:10px;object-fit:cover;background:var(--bg2)">
    <div style="flex:1 1 260px"><h3>${esc(x.artist || x.name)} – ${esc(x.title)}</h3>
    <div class="mute small">Resident ${esc(x.name)} · ${mb(x.size || 0)} · eingereicht ${esc(fmtTs(x.t))}${x.origName ? ` · Original: ${esc(x.origName)}` : ""}</div>
    <div class="small">${x.releaseLink ? `Release: <a href="${esc(x.releaseLink)}" target="_blank" rel="noopener">${esc(x.releaseLink.replace(/^https:\/\/(www\.)?/, "").slice(0, 70))}</a>${x.masteredBy ? ` · Mastering: ${esc(x.masteredBy)}` : ""}${x.rightsOk ? " · Rechte inkl. Samples bestätigt" : ""}` : '<span class="mute">Kein Release-Link (vor dem 19.12. eingereicht)</span>'}</div>${extra}</div></div>
    <div data-tplayer="${esc(x.id)}"></div>
    <div class="actions">${actions}</div></li>`;
}

// Zugang sperren: the resident's tracks leave the rotation right away (the calendar sync does the same for deleted logins)
export async function endTracks(uid) {
  const s = await fsM.getDocs(fsM.query(fsM.collection(db, "tracks"), fsM.where("uid", "==", uid)));
  for (const d of s.docs) {
    const x = d.data();
    if (x.status === "rotation") { await drop(x.path); await fsM.updateDoc(d.ref, { status: "ended", path: "", endedAt: fsM.serverTimestamp(), endedBy: "admin" }); }
    else if (x.status === "new" || x.status === "approved") {
      await drop(x.path, x.coverPath);
      await fsM.updateDoc(d.ref, { status: x.driveId ? "ended" : "removed", path: "", ...(x.driveId ? {} : { coverPath: "" }), endedAt: fsM.serverTimestamp(), endedBy: "admin" });
    }
  }
}

export function startTracks(unsub) {
  unsub.push(fsM.onSnapshot(fsM.doc(db, "config", "trackMail"), d => {
    MAILCFG = d.exists() ? d.data() : {};
    for (const k of FIELDS) { const el = $("#tm_" + k); if (el && document.activeElement !== el) el.value = MAILCFG[k] ?? TRACK_MAIL[k] ?? ""; }
  }));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "tracks"), fsM.orderBy("t", "desc"), fsM.limit(400)), async s => {
    const l = s.docs.map(d => ({ id: d.id, ...d.data() }));
    T = Object.fromEntries(l.map(x => [x.id, x]));
    const by = st => l.filter(x => x.status === st);
    const nw = by("new"), ok = by("approved"), rot = by("rotation"), gone = by("ended");
    const b = $("#nTracks"); b.hidden = !(nw.length + ok.length + gone.length); b.textContent = nw.length + ok.length + gone.length;
    const listen = x => x.path ? `<button class="btn ghost" data-tlisten="${esc(x.id)}">Anhören</button>` : "";
    $("#tracksNew").innerHTML = nw.map(x => item(x,
      `${listen(x)}<button class="btn" data-taccept="${esc(x.id)}">Annehmen</button><button class="btn bad" data-tdecline="${esc(x.id)}">Ablehnen</button>`)).join("")
      || '<li class="mute">Keine neuen Tracks.</li>';
    $("#tracksOk").innerHTML = ok.map(x => item(x,
      `<button class="btn" data-tdl="${esc(x.id)}">Herunterladen</button>${x.driveLink ? `<a class="btn ghost" href="${esc(x.driveLink)}" target="_blank" rel="noopener">In Drive</a>` : ""}<button class="btn ghost" data-trot="${esc(x.id)}">In Rotation ✓</button>`,
      `<p class="small">Zusage geschickt ${esc(fmtTs(x.approvedAt))}. Claude lädt den Track von selbst bei Radio King in den Ordner <b>Music</b>. Sobald er zum ersten Mal läuft, rutscht er hier automatisch nach „In Rotation“. Die Knöpfe brauchst du nur, falls du es selbst machen willst.</p>`)).join("")
      || '<li class="mute">Nichts hochzuladen.</li>';
    $("#tracksRot").innerHTML = rot.map(x => `<li><b>${esc(x.artist || x.name)} – ${esc(x.title)}</b> <span class="mute small">· ${x.plays ? `${x.plays}× gespielt, zuletzt ${esc(fmtTs(x.lastPlayedAt))}` : "noch nicht gespielt"}</span>
      <div class="actions"><button class="btn ghost bad" data-tend="${esc(x.id)}">Aus Rotation nehmen</button></div></li>`).join("")
      || '<li class="mute">Noch keine Tracks in der Rotation.</li>';
    $("#tracksGone").innerHTML = gone.map(x => item(x,
      `<button class="btn" data-tremoved="${esc(x.id)}">Bei Radio King gelöscht ✓</button>`,
      `<p class="small">${x.endedBy === "admin" && x.endedReason === "manual" ? "Von dir aus der Rotation genommen." : "Der Resident-Zugang ist beendet."} Bitte bei Radio King im Ordner <b>Music</b> löschen.</p>`)).join("")
      || '<li class="mute">Nichts zu löschen.</li>';
    $("#tracksGoneBox").hidden = !gone.length;
    for (const img of document.querySelectorAll("[data-timg]")) {
      const x = T[img.dataset.timg];
      if (x?.coverPath) url(x.coverPath).then(u => img.src = u).catch(() => {});
    }
  }));
}

document.addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.tskip) {  // jump 30 seconds back/forward in the track player
    const a = t.closest("[data-tplayer]")?.querySelector("audio"); if (!a) return;
    const end = isFinite(a.duration) ? a.duration : Infinity;
    a.currentTime = Math.min(Math.max(0, a.currentTime + Number(t.dataset.tskip)), Math.max(0, end - 0.5));
    return;
  }
  const d = t.dataset, id = d.tlisten || d.taccept || d.tdecline || d.tdl || d.trot || d.tend || d.tremoved;
  if (!id || !T[id]) return;
  const x = T[id];
  try {
    if (d.tlisten) {
      const box = document.querySelector(`[data-tplayer="${CSS.escape(id)}"]`);
      box.innerHTML = `<audio controls preload="none" style="width:100%;margin-top:12px" src="${esc(await url(x.path))}"></audio>`
        + `<div style="display:flex;gap:10px;margin-top:8px"><button class="btn ghost" data-tskip="-30" style="flex:1;min-height:48px;font-size:17px">« 30 Sek.</button><button class="btn ghost" data-tskip="30" style="flex:1;min-height:48px;font-size:17px">30 Sek. »</button></div>`;
      box.querySelector("audio").play().catch(() => {}); t.remove();
    }
    if (d.taccept) {
      const a = (await fsM.getDoc(fsM.doc(db, "access", x.uid))).data() || {};
      if (!a.email) throw new Error("Für diesen Resident ist keine E-Mail hinterlegt.");
      if (!confirm(`„${x.title}“ von ${x.name} annehmen? Die Zusage-Mail geht an ${a.email}.`)) return;
      t.disabled = true;
      const cover = x.coverPath ? await url(x.coverPath).catch(() => "") : "";
      await queueMail(db, fsM, "trackAccept", { cfg: MAILCFG, name: x.name, title: x.title, site: SITE, cover }, { to: a.email, kind: "track-accept" });
      await fsM.updateDoc(fsM.doc(db, "tracks", id), { status: "approved", approvedAt: fsM.serverTimestamp(), coverUrl: cover, plays: 0 });
    }
    if (d.tdecline) {
      if (!confirm(`„${x.title}“ von ${x.name} ablehnen? Es geht keine Mail raus, Track und Cover werden gelöscht.`)) return;
      t.disabled = true; await drop(x.path, x.coverPath);
      await fsM.updateDoc(fsM.doc(db, "tracks", id), { status: "declined", path: "", coverPath: "", doneAt: fsM.serverTimestamp() });
    }
    if (d.tdl) { t.disabled = true; location.href = await url(x.path); t.disabled = false; }
    if (d.trot) {
      if (!confirm("Track ist bei Radio King im Ordner Music? Ab jetzt sieht der DJ jedes Abspielen im Resident-Bereich." + (x.driveLink ? " Die Datei wird hier gelöscht (die Kopie in Drive bleibt)." : ""))) return;
      t.disabled = true;
      if (x.driveLink) await drop(x.path);
      await fsM.updateDoc(fsM.doc(db, "tracks", id), { status: "rotation", rotationAt: fsM.serverTimestamp(), ...(x.driveLink ? { path: "" } : {}) });
    }
    if (d.tend) {
      if (!confirm(`„${x.title}“ aus der Rotation nehmen? Du löschst ihn danach bei Radio King.`)) return;
      t.disabled = true; await drop(x.path);
      await fsM.updateDoc(fsM.doc(db, "tracks", id), { status: "ended", path: "", endedAt: fsM.serverTimestamp(), endedBy: "admin", endedReason: "manual" });
    }
    if (d.tremoved) {
      t.disabled = true; await drop(x.path, x.coverPath);
      await fsM.updateDoc(fsM.doc(db, "tracks", id), { status: "removed", path: "", coverPath: "", removedAt: fsM.serverTimestamp() });
    }
  } catch (err) { alert(err.code ? niceError(err, true) : err.message); t.disabled = false; }
});

$("#trackMailForm").addEventListener("submit", async e => {
  e.preventDefault();
  const next = Object.fromEntries(FIELDS.map(k => [k, $("#tm_" + k).value.trim()]));
  try { await fsM.setDoc(fsM.doc(db, "config", "trackMail"), next); MAILCFG = next;
    const n = FIELDS.flatMap(k => untranslated(next[k])).length;  // see admin/guests.js
    setMsg($("#tmMsg"), "Gespeichert ✓" + (n ? ` ${n} Textstellen sind noch nicht übersetzt und erscheinen in allen Sprachen so wie hier. Sag Claude Bescheid, dann werden sie übersetzt.` : ""), "ok"); }
  catch (err) { setMsg($("#tmMsg"), niceError(err, true), "err"); }
});
const preview = make => () => {
  const cfg = Object.fromEntries(FIELDS.map(k => [k, $("#tm_" + k).value.trim()]));
  const m = make(cfg, { name: "DJ Example", title: "Sunset Over Cala Llonga", site: SITE, cover: SITE + "img/logo-512.png", plays: 3, time: "21:30" });
  const w = open("", "_blank"); if (w) { w.document.write(m.html); w.document.close(); }
};
$("#tmAcceptPreview").addEventListener("click", preview(trackAcceptMail));
