// Activity log of Mission Control (Dragan 17.12.2026): everything residents, guest DJs and ISR do, in activity/{id}.
// portal/fb.js reports every successful write; describe() / describeAdmin() turn the ones that matter into one line
// (German, the log is only for ISR's admin page). Only admins can read the log (firestore.rules /activity).
//   activity/{id}: uid, slug, name, role ("resident" | "guest" | "admin"), kind, text, ref (document path), t
//   admin entries also: email, tslug / tname (the DJ the action was about)
// The admin tab "Protokoll" (admin/activity.js) adds what happened before the log existed from the documents themselves.
// namespace import on purpose: a browser that still has an older fb.js cached (no onWrite yet) must not break the page
import * as FB from "./fb.js";
const { db } = FB, fsRaw = FB.fsRaw || FB.fsM, onWrite = FB.onWrite || (() => {});

let ACTOR = null;
const PREV = {};  // last known state of documents whose changes are compared (pages/{slug})

const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
// "2026-12-26" + 20 → "Sa 26.12.2026, 20:00 Uhr"
export function slotLabel(date, hour) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date || "")) return String(date || "");
  const d = new Date(date + "T12:00:00Z");
  return `${WD[d.getUTCDay()]} ${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}` + (hour !== undefined && hour !== "" ? `, ${String(hour).padStart(2, "0")}:00 Uhr` : "");
}
const slotOf = id => { const [d, h] = String(id).split("_"); return slotLabel(d, h); };
const cut = (s, n = 140) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const q = s => `„${cut(s, 100)}“`;
const PUB = { mixcloud: "Mixcloud-Upload", soundcloud: "SoundCloud-Upload", repost: "SoundCloud-Repost" };
export const CH = { announcements: "#announcements", general: "#resident-chat", collabs: "#collab-chat" };

// who is acting: { uid, slug, name, role } for residents and guest DJs, { uid, email, role: "admin" } for ISR
export function startActivity(actor) { ACTOR = actor; }
export function stopActivity() { ACTOR = null; }
export const seedActivity = (path, data) => { PREV[path] = data ? JSON.parse(JSON.stringify(data)) : null; };

export function logActivity(kind, text, ref = "", extra = {}) {
  if (!ACTOR) return Promise.resolve();
  const base = ACTOR.role === "admin"
    ? { uid: ACTOR.uid, email: ACTOR.email || "", role: "admin", ...(extra.tslug ? { tslug: extra.tslug } : {}), ...(extra.tname ? { tname: extra.tname } : {}) }
    : { uid: ACTOR.uid, slug: ACTOR.slug || "", name: ACTOR.name || "", role: ACTOR.role };
  return fsRaw.addDoc(fsRaw.collection(db, "activity"), { ...base, kind, text: cut(text, 400), ref: String(ref).slice(0, 300), t: fsRaw.serverTimestamp() })
    .catch(e => console.warn("activity log:", e && e.code || e));
}

// "Mission Control geöffnet": at most once every 30 minutes per browser
export function logOpened() {
  if (!ACTOR) return;
  const k = "isr-act-open-" + ACTOR.uid;
  try { if (Date.now() - (+localStorage.getItem(k) || 0) < 30 * 60e3) return; localStorage.setItem(k, String(Date.now())); } catch (e) {}
  logActivity("open", ACTOR.role === "guest" ? "Mission Control geöffnet (Gast)" : "Mission Control geöffnet");
}

function pageChange(path, d) {
  const old = PREV[path], out = [];
  const ph = x => (x && Array.isArray(x.photos) ? x.photos : []);
  if (old !== undefined) {
    const a = ph(old), b = ph(d), add = b.filter(u => !a.includes(u)).length, del = a.filter(u => !b.includes(u)).length;
    if (add) out.push({ kind: "photo", text: add === 1 ? "Foto hochgeladen" : `${add} Fotos hochgeladen` });
    if (del) out.push({ kind: "photo", text: del === 1 ? "Foto entfernt" : `${del} Fotos entfernt` });
    if (!add && !del && (old?.photoUrl || "") !== (d.photoUrl || "")) out.push({ kind: "photo", text: "Neues Seitenfoto gewählt" });
    const what = [];
    if ((old?.bio || "") !== (d.bio || "")) what.push("Bio");
    if (JSON.stringify(old?.links || {}) !== JSON.stringify(d.links || {})) what.push("Links");
    if (what.length) out.push({ kind: "page", text: `Page geändert: ${what.join(" und ")}` + (d.removed ? " (Sätze gegen die Hausregeln entfernt)" : "") });
    if (!out.length && !add && !del) out.push({ kind: "page", text: "Page gespeichert (ohne Änderung)" });
  } else out.push({ kind: "page", text: "Page gespeichert" });
  seedActivity(path, d);
  return out;
}

// a write of a resident or guest DJ → entries (or nothing)
function describe({ op, path, data }) {
  const [col, id, sub, mid] = path.split("/"), d = data || {};
  switch (col) {
    case "slots":
      if (op === "delete") return { kind: "cancel", text: `Slot storniert: ${slotOf(id)}` };
      if (op === "set") return { kind: "booking", text: (d.guestKey ? "Gast-Slot gebucht: " : "Slot gebucht: ") + slotOf(id) };
      return null;
    case "shows":
      if (op === "add") return { kind: "show", text: `Show eingereicht: ${q(d.title)}, Sendung ${slotLabel(d.airDate)}${d.airTime ? " " + d.airTime : ""}${d.late ? " (nach der Frist)" : ""}` };
      if (op === "delete") return { kind: "show", text: "Show-Upload gelöscht" };
      return null;
    case "promo":
      if (op === "add") return { kind: "show", text: `Promo-Foto eingereicht${d.files?.length > 1 ? ` (${d.files.length})` : ""}` };
      if (op === "delete") return { kind: "show", text: "Promo-Foto gelöscht" };
      return null;
    case "publish":
      if (op === "add") return { kind: "publish", text: `${PUB[d.kind] || "Einreichung"} eingereicht: ${d.kind === "repost" ? cut(d.link, 120) : q(d.title)}` };
      if (op === "delete") return { kind: "publish", text: "Mixcloud/SoundCloud-Einreichung zurückgezogen" };
      return null;
    case "tracks":
      if (op === "add") return { kind: "track", text: `Track eingereicht: ${d.artist ? cut(d.artist, 60) + " – " : ""}${q(d.title)}` };
      return null;
    case "pages":
      return op === "set" ? pageChange(path, d) : null;
    case "pushes":
      if (op === "delete") return { kind: "push", text: `Push-Nachricht gelöscht (Show ${cut(id.split("_").pop(), 20)})` };
      if (d.order) return { kind: "push", text: `Push-Nachricht gebucht, mit PayPal bezahlt: ${q(d.text)}` };
      if (d.spin) return { kind: "push", text: `Push-Nachricht gebucht mit Glücksrad-Gewinn: ${q(d.text)}` };
      return { kind: "push", text: `Push-Nachricht gebucht${d.credit ? " mit Credit" : ""}: ${q(d.text)}` };
    case "pushBuys":
      return op === "set" || op === "add" ? { kind: "push", text: `Push-Credits gekauft: ${d.pack === 10 ? "10er-Pack (99 €)" : "1 Credit (11,90 €)"}` } : null;
    case "spins":
      if (d.spun) return { kind: "wheel", text: "Glücksrad gedreht" };
      if (d.ship) return { kind: "wheel", text: `Gewinn: Größe ${cut(d.ship.size, 10)} und Lieferadresse angegeben` };
      if (d.claim) return { kind: "wheel", text: `Shop-Gutschein eingelöst: Bestellung ${cut(d.claim.order, 40)}, ${d.claim.total} €` };
      return null;
    case "archiveSubs":
      return { kind: "archive", text: "Show-Archiv-Abo abgeschlossen (PayPal)" };
    case "community":
      if (sub !== "msgs") return null;
      if (op === "add") return { kind: "chat", text: `${CH[id] || "#" + id}: ${q(d.text)}` };
      if (op === "delete") return { kind: "chat", text: `${CH[id] || "#" + id}: eigene Nachricht gelöscht` };
      if (op === "update" && "text" in d) return { kind: "chat", text: `${CH[id] || "#" + id}: Nachricht bearbeitet: ${q(d.text)}` };
      return null;
    case "board":
      if (sub === "msgs") return op === "add" && d.join ? { kind: "chat", text: "Blackboard: Interesse an einem Angebot gezeigt" } : null;
      if (op === "add") return { kind: "chat", text: `Blackboard: Angebot veröffentlicht: ${q(d.text)}` };
      if (op === "delete") return { kind: "chat", text: "Blackboard: eigenes Angebot gelöscht" };
      if ("text" in d) return { kind: "chat", text: `Blackboard: Angebot bearbeitet: ${q(d.text)}` };
      if ("closed" in d) return { kind: "chat", text: d.closed ? "Blackboard: Angebot beendet" : "Blackboard: Angebot wieder geöffnet" };
      return null;
    case "communityBlocked":
      return op === "add" ? { kind: "chat", text: `${CH[d.ch] || "#" + d.ch}: Nachricht blockiert (Hausregeln: ${cut(d.why, 60)}): ${q(d.text)}` } : null;
    case "access":
      if (op === "update" && "bookKey" in d) return { kind: "signup", text: "Neuer Gast-Link übernommen (z. B. Supporter-Slot)" };
      return null;
  }
  return null;
}

const STATUS_DE = {
  shows: { done: "Show als programmiert markiert" },
  promo: { done: "Promo als gepostet markiert" },
  requests: { approved: "Anmeldung freigegeben", declined: "Anmeldung abgelehnt" },
  guests: { approved: "Gast-Mix angenommen", declined: "Gast-Mix abgelehnt", booked: "Gast eingeplant", done: "Gast-Show als gesendet markiert" },
  tracks: { approved: "Track angenommen", declined: "Track abgelehnt", rotation: "Track in die Rotation genommen", ended: "Track aus der Rotation genommen", removed: "Track entfernt" },
  pushes: { scheduled: "Push-Nachricht als eingeplant markiert" },
  spins: { done: "Glücksrad-Gewinn als erledigt markiert" },
  donations: { sent: "Spende einem Gast zugeordnet (Supporter-Link)", done: "Spende als erledigt markiert" },
};
const CONFIG_DE = { slots: "Buchungszeiten/Profile", guestMail: "Gast-Mails", trackMail: "Track-Mail", mixcloud: "Mixcloud-Start/Launch-Datum", drive: "Google Drive", driveConnect: "Google Drive" };
const SKIP_ADMIN = new Set(["activity", "communityMeta", "communityWins", "invites", "guestBook", "adminconfig", "photoDrive", "verify", "pwreq", "mailweb", "communityPush"]);

// a write on the admin page → entry (kind "admin"); tslug / tname name the DJ when the data says who
function describeAdmin({ op, path, data }) {
  const [col, id, sub] = path.split("/"), d = data || {};
  if (SKIP_ADMIN.has(col)) return null;
  if (col === "spins" && !d.status) return null;  // test spins on the admin page (Glücksrad tab)
  const who = { tslug: typeof d.slug === "string" ? d.slug : "", tname: typeof d.name === "string" ? d.name : "" };
  const st = d.status && STATUS_DE[col]?.[d.status];
  let text = "";
  if (col === "mail" && op === "add") return { kind: "mail", text: `Mail verschickt (${d.kind || "Mail"}) an ${cut(d.to, 80)}${d.message?.subject ? ": " + q(d.message.subject) : ""}` };
  if (st) text = st + (col === "guests" && d.status === "booked" ? `: ${slotLabel(d.airDate)} ${d.airTime || ""}` : "");
  else if (col === "slots") text = op === "delete" ? `Slot storniert/Sperre aufgehoben: ${slotOf(id)}` : d.blocked ? `Slot gesperrt: ${slotOf(id)}` : `Slot gebucht: ${slotOf(id)}`;
  else if (col === "shows" && op === "delete") text = "Show-Upload gelöscht";
  else if (col === "promo" && op === "delete") text = "Promo gelöscht";
  else if (col === "access") {
    if (op === "set") text = `Zugang angelegt${d.email ? " für " + cut(d.email, 80) : ""}${d.via === "request" ? " (Anmeldung freigegeben)" : ""}`;
    else if ("disabled" in d) text = d.disabled ? "Login gesperrt" : "Login entsperrt";
    else if ("profile" in d) text = d.profile && typeof d.profile === "string" ? `Buchungsprofil gesetzt: ${d.profile}` : "Buchungsprofil entfernt (Patreon-Stufe gilt)";
    else if ("invite" in d) text = "Passwort-Link erneut verschickt";
    else return null;
  }
  else if (col === "guests" && "supporter" in d) text = `Gast als Supporter markiert (${cut(d.supporter, 30)})`;
  else if (col === "config") text = `Einstellung geändert: ${CONFIG_DE[id] || id}`;
  else if (col === "photoPicks") { text = "Foto-Bewertung geändert"; who.tslug = id; }
  else if (col === "pages") { text = "Page bearbeitet (Admin)"; who.tslug = id; }
  else if (col === "community" && sub === "msgs") {
    if (op === "add") text = `ISR schreibt in ${CH[id] || "#" + id}: ${q(d.text)}`;
    else if (op === "delete") text = `Chat-Nachricht gelöscht (${CH[id] || "#" + id})`;
    else if ("pinned" in d) text = d.pinned ? "Chat-Nachricht angepinnt" : "Chat-Nachricht losgelöst";
    else if ("text" in d) text = "Eigene Chat-Nachricht bearbeitet";
    else return null;
  }
  else if (col === "board") {
    if (sub === "msgs") return null;
    if (op === "add") text = `ISR stellt ein Angebot auf das Blackboard: ${q(d.text)}`;
    else if (op === "delete") text = "Blackboard-Angebot gelöscht";
    else if ("ok" in d) text = "Blackboard-Angebot freigegeben";
    else if ("text" in d) text = "Eigenes Blackboard-Angebot bearbeitet";
    else if ("closed" in d) text = d.closed ? "Eigenes Blackboard-Angebot beendet" : "Eigenes Blackboard-Angebot wieder geöffnet";
    else return null;
  }
  else if (col === "communityMod") text = "Chat-Moderation: Stummschaltung/Sperre geändert";
  else if (col === "communityBlocked") return null;
  else if (col === "communityMembers") text = "Chat-Mitglied geändert";
  else text = `${{ set: "geändert", add: "angelegt", update: "geändert", delete: "gelöscht" }[op]}: ${col}`;
  return { kind: "admin", text, ...who };
}

onWrite(o => {
  if (!ACTOR || !o.path || o.path.startsWith("activity/")) return;
  let e = ACTOR.role === "admin" ? describeAdmin(o) : describe(o);
  if (!e) return;
  for (const x of Array.isArray(e) ? e : [e]) logActivity(x.kind, x.text, o.path, x);
});
