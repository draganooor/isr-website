// Resident area, tab "Your Tracks": a resident sends a finished track (square cover, audio, track name) for ISR's daily rotation.
// The audio is turned into the station's format in the browser (MP3 192 kbps, title, artist and cover written into the file),
// then it waits in "tracks" for ISR on the admin page. Accepted tracks go to Radio King (folder "Music" = daily rotation);
// the calendar sync emails the resident each time one is played (scripts/track_plays.py) and removes them when the residency ends.
import { cfg, db, st, fsM, stM, $, esc, safeName, setMsg as setMsg0, niceError as niceError0, typeOf } from "../portal/fb.js";
import { toJpeg } from "../portal/photojpeg.js?v=1";
import { t, tn, LOC } from "./i18n.js?v=73";
const setMsg = (el, s, k) => setMsg0(el, t(s), k);
const niceError = e => { const s = niceError0(e), w = "Something went wrong:"; return s.startsWith(w) ? t(w) + s.slice(w.length) : t(s); };
import { mp3Info } from "../portal/audio.js?v=4";
import { bigUpload } from "../portal/bigupload.js?v=4";

const MIN = 1000, SIZE = 1400; // cover: smallest side we accept, size we store
const STATUS = {
  new: ["Waiting for review", "new"], approved: ["Accepted, going into rotation", "done"], rotation: ["In daily rotation", "done"],
  declined: ["Not selected this time", ""], ended: ["Removed from rotation", ""], removed: ["Removed from rotation", ""]
};
const fmt = t => t?.toDate ? t.toDate().toLocaleString(LOC, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }) : "";
const fmtPlay = t => t?.toDate ? t.toDate().toLocaleString(LOC, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }) : "";
// only released tracks (Dragan, 19.12.2026): a link to the track on Beatport, Traxsource or Juno Download (they only take music through labels and distributors), same check as firestore.rules
const RELEASE = /^https:\/\/([a-z0-9-]+\.)*(beatport\.com|traxsource\.com|junodownload\.com)\/\S*$/;
let me = null, acc = null, cover = null, busy = false;

// center-cropped square JPEG, so every cover looks the same in Radio King and in the emails
async function squareCover(file) {
  let img;
  try { img = await createImageBitmap(await toJpeg(file)); } catch (e) { throw new Error("This picture can't be read here. Please use a JPG or PNG."); }
  const side = Math.min(img.width, img.height);
  if (side < MIN) throw new Error(t("This cover is only {w} × {h} px. Please use at least {min} × {min} px.", { w: img.width, h: img.height, min: MIN }));
  const out = Math.min(SIZE, side), c = document.createElement("canvas"); c.width = c.height = out;
  c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
  const blob = await new Promise(r => c.toBlob(r, "image/jpeg", .9));
  if (!blob) throw new Error("This picture can't be read here. Please use a JPG or PNG.");
  return { blob, cropped: Math.abs(img.width - img.height) > side * 0.02 };
}

$("#tCover").addEventListener("change", async () => {
  const f = $("#tCover").files[0], box = $("#tCoverBox"), m = $("#tCoverMsg");
  cover = null; box.classList.add("hidden"); setMsg($("#tMsg"), "");
  if (!f) return;
  if (!/^image\//.test(typeOf(f))) { $("#tCover").value = ""; return setMsg($("#tMsg"), "Please choose a picture (JPG or PNG) as cover.", "err"); }
  setMsg($("#tMsg"), t("Checking \"{name}\"…", { name: f.name }));
  try {
    const r = await squareCover(f); if ($("#tCover").files[0] !== f) return; setMsg($("#tMsg"), ""); cover = r.blob;
    $("#tCoverImg").src = URL.createObjectURL(cover);
    m.textContent = r.cropped ? t("Your picture wasn't square, so we cut it to the square shown here. If that doesn't look right, choose a square cover.") : "";
    box.classList.remove("hidden");
  } catch (err) { $("#tCover").value = ""; setMsg($("#tMsg"), err.message, "err"); }
});

$("#trackForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (busy) return;
  const msg = $("#tMsg"), btn = $("#tBtn"), bar = $("#tBar"), f = $("#tFile").files[0], title = $("#tTitle").value.trim(), artist = $("#tArtist").value.trim();
  if (!cover) return setMsg(msg, "Please choose a square cover.", "err");
  if (!f) return setMsg(msg, "Please choose your audio file.", "err");
  if (!artist) return setMsg(msg, "Please type the artist.", "err");
  if (!title) return setMsg(msg, "Please type the track name.", "err");
  const link = $("#tLink").value.trim();
  if (!RELEASE.test(link)) return setMsg(msg, "Please paste the link to your released track on Beatport, Traxsource or Juno Download.", "err");
  const master = $("#tMaster").value.trim();
  if (master.length < 2) return setMsg(msg, "Please tell us who mastered your track (mastering studio or engineer). We only play professionally mastered tracks.", "err");
  if (!$("#tRights").checked) return setMsg(msg, "Please confirm that you own all rights to this track, including the samples.", "err");
  if (f.size > 1.6e9) return setMsg(msg, "This file is bigger than 1.5 GB. Please send a single track.", "err");
  const isMp3 = /\.mp3$/i.test(f.name) || f.type === "audio/mpeg";
  if (!isMp3 && !/\.(wav|aiff?|flac|m4a|aac|ogg|alac)$/i.test(f.name) && !/^audio\//.test(typeOf(f))) return setMsg(msg, "Please choose an audio file (WAV, AIFF, FLAC, MP3 or M4A).", "err");
  busy = true; btn.disabled = true;
  const show = (text, p) => { setMsg(msg, text); bar.hidden = false; bar.value = p; };
  try {
    // already MP3 192 kbps constant: the sound stays as it is, only title, artist and cover are added
    const info = isMp3 ? await mp3Info(f).catch(() => null) : null, copy = !!(info && !info.vbr && info.kbps === 192);
    show(t("Preparing your track… {p}%", { p: 0 }), 0);
    let out;
    try {
      const { toTrack } = await import("../portal/convert.js?v=2");
      out = await toTrack(f, { title, artist, cover, copy, onProgress: p => show(t("Preparing your track… {p}%", { p: Math.round(p * 100) }), p / 2) });
    } catch (err) {
      console.error(err);
      throw new Error("Sorry, this file couldn't be read. Please try a WAV or MP3 file, or use Chrome on a computer.");
    }
    if (out.size > 60e6) throw new Error("This file is too long for a track (more than 40 minutes). Please send a single track.");
    const u = me, stamp = Date.now();
    const path = `tracks/${u.uid}/${stamp}-${safeName(out.name)}`, coverPath = `tracks/${u.uid}/${stamp}-cover.jpg`;
    show(t("Uploading… {p}%", { p: 50 }), 0.5);
    await bigUpload({ bucket: cfg.storageBucket, path: coverPath, file: cover, type: "image/jpeg", getToken: () => u.getIdToken() });
    await bigUpload({ bucket: cfg.storageBucket, path, file: out, type: "audio/mpeg", getToken: () => u.getIdToken(),
      onProgress: (sent, total) => { const p = 0.5 + 0.5 * (total ? sent / total : 0); show(t("Uploading… {p}% · keep this page open", { p: Math.round(p * 100) }), p); } });
    await fsM.addDoc(fsM.collection(db, "tracks"), {
      uid: u.uid, slug: acc.slug, name: acc.name, artist, title, path, fileName: out.name, size: out.size, coverPath,
      converted: !copy, origName: f.name.slice(-200), releaseLink: link, masteredBy: master.slice(0, 150), rightsOk: true, status: "new", t: fsM.serverTimestamp()
    });
    bar.hidden = true;
    setMsg(msg, "Thanks! Your track arrived at ISR. You'll get an email if it goes into our daily rotation.", "ok");
    $("#tFile").value = ""; $("#tTitle").value = ""; $("#tLink").value = ""; $("#tMaster").value = ""; $("#tRights").checked = false; $("#tArtist").value = acc.name; $("#tCover").value = ""; cover = null; $("#tCoverBox").classList.add("hidden");
  } catch (err) { bar.hidden = true; setMsg(msg, /^(Sorry|This file)/.test(err.message || "") ? err.message : niceError(err), "err"); }
  busy = false; btn.disabled = false;
});
addEventListener("beforeunload", e => { if (busy) { e.preventDefault(); e.returnValue = ""; } });

// the resident's own tracks with their state; returns the function that stops listening
export function watchTracks(user, access) {
  me = user; acc = access;
  if (!$("#tArtist").value) $("#tArtist").value = acc.name;
  return fsM.onSnapshot(fsM.query(fsM.collection(db, "tracks"), fsM.where("uid", "==", user.uid)), async s => {
    const l = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 0) - (a.t?.seconds || 0));
    const list = $("#trackList");
    list.innerHTML = l.map(x => {
      const [label, cls] = STATUS[x.status] || [x.status, ""];
      // every play with date and time (noted by the calendar sync from Radio King's "now playing"), newest first
      const log = (x.playLog || []).slice().reverse();
      const plays = log.length ? `<details${log.length <= 5 ? " open" : ""}><summary class="small">${tn(log.length, "Played {n} time on Ibiza Stardust Radio (Ibiza time)", "Played {n} times on Ibiza Stardust Radio (Ibiza time)")}</summary>
        <ul class="mute small" style="margin:6px 0 0;padding-inline-start:18px;max-height:220px;overflow:auto">${log.map(t => `<li>${esc(fmtPlay(t))}</li>`).join("")}</ul></details>`
        : x.status === "rotation" ? `<div class="mute small">${t("Not played yet. Every play will show up here with date and time.")}</div>` : "";
      return `<li style="display:flex;gap:14px;align-items:flex-start"><img data-tcover="${esc(x.coverPath || "")}" alt="" style="width:64px;height:64px;border-radius:10px;object-fit:cover;background:var(--bg2);flex:none">
        <div><b>${esc(x.artist ? x.artist + " – " : "")}${esc(x.title)}</b><span class="pill ${cls}">${esc(t(label))}</span><div class="mute small">${t("Sent {when}", { when: esc(fmt(x.t)) })}</div>${plays}</div></li>`;
    }).join("") || `<li class="mute">${t("No tracks submitted yet.")}</li>`;
    for (const img of list.querySelectorAll("[data-tcover]")) {
      if (img.dataset.tcover) stM.getDownloadURL(stM.ref(st, img.dataset.tcover)).then(u => img.src = u).catch(() => {});
    }
  }, () => {});
}
