// Automatic emails, run by .github/workflows/recaps.yml:
//   node scripts/send-recaps.mjs          guest recaps: ~30 minutes after a guest set ends, the guest gets the email with
//                                         the link to their recap page (only guests whose email is saved in the admin page)
//   node scripts/send-recaps.mjs digest   resident digest: once a day, residents with new messages get a short note
// Emails go out like the welcome email: a document in the Firestore collection `mail`, sent by the "Trigger Email" extension.
// Needs the repository secret FIREBASE_SA (a Firebase service account key, JSON). Without it the script does nothing.
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { setWords, chatItems, igItems, setItems, highlights, stats, setEnd, fmtDay, RECAP_DAYS } from "../portal/sets.js";
import { recapMail, digestMail } from "../portal/recap-mail.js";

const ROOT = new URL("../", import.meta.url);
const readJSON = (f, d) => { try { return JSON.parse(readFileSync(new URL(f, ROOT), "utf8")); } catch (e) { return d; } };
const CFG = readJSON("chat-config.json", {}).firebase || {};
const DB = String(CFG.databaseURL || "").replace(/\/$/, "");
const SITE = (process.env.SITE_URL || "https://draganooor.github.io/isr-website/").replace(/\/?$/, "/");
const WAIT = 30 * 60000;   // after the chat closes, so the last Instagram comments are in
const LOOKBACK = 3 * 86400000;

const SA = (() => { try { return JSON.parse(process.env.FIREBASE_SA || ""); } catch (e) { return null; } })();
if (!SA || !SA.private_key) { console.log("FIREBASE_SA is not set, skipping automatic emails (see GUEST-RECAP.md)."); process.exit(0); }
const PROJECT = SA.project_id || CFG.projectId;
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

// --- Google login with the service account (signed JWT -> access token) ---
const b64 = x => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
async function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", typ: "JWT" }), body = b64({ iss: SA.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(SA.private_key).toString("base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${sig}` }) });
  if (!r.ok) throw new Error("Google login failed: " + (await r.text()).slice(0, 200));
  return (await r.json()).access_token;
}
const TOKEN = await token();

// --- Firestore REST with plain JS values ---
const toFS = v => v === null || v === undefined ? { nullValue: null } : v instanceof Date ? { timestampValue: v.toISOString() }
  : typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(toFS) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFS(x)])) } };
const fromFS = f => "stringValue" in f ? f.stringValue : "integerValue" in f ? +f.integerValue : "doubleValue" in f ? f.doubleValue : "booleanValue" in f ? f.booleanValue
  : "timestampValue" in f ? Date.parse(f.timestampValue) : "mapValue" in f ? fields(f.mapValue.fields || {}) : "arrayValue" in f ? (f.arrayValue.values || []).map(fromFS) : null;
const fields = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, fromFS(v)]));
async function fs(path, { method = "GET", body, query = "" } = {}) {
  const r = await fetch(`${FS}${path}${query}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  if (r.status === 404 && method === "GET") return null;
  if (!r.ok) throw new Error(`Firestore ${method} ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
const getDoc = async p => { const d = await fs("/" + p); return d ? { id: d.name.split("/").pop(), ...fields(d.fields) } : null; };
const setDoc = (p, v) => fs("/" + p, { method: "PATCH", body: { fields: toFS(v).mapValue.fields } });
const addDoc = (c, v) => fs("/" + c, { method: "POST", body: { fields: toFS(v).mapValue.fields } });
async function listDocs(c) {
  const out = []; let page = "";
  do {
    const d = await fs("/" + c, { query: `?pageSize=300${page ? "&pageToken=" + encodeURIComponent(page) : ""}` });
    for (const x of (d && d.documents) || []) out.push({ id: x.name.split("/").pop(), ...fields(x.fields) });
    page = d && d.nextPageToken;
  } while (page);
  return out;
}
const sendMail = (to, message, kind) => addDoc("mail", { to, message, kind, t: new Date() });

// --- shared data ---
const getRT = p => fetch(`${DB}/${p}.json`).then(r => r.ok ? r.json() : null).catch(() => null);
setWords(readJSON("moderation.json", {}).words);
const ARCHIVE = igItems(readJSON("instagram-archive.json", []));
const SETS = Object.entries((await getRT("sets")) || {}).map(([id, v]) => ({ id, ...v })).filter(s => typeof s.start === "number");

async function recaps() {
  const over = await getDoc("public/residents").then(d => d ? JSON.parse(d.data || "{}") : {}).catch(() => ({}));
  const residents = new Set([...readJSON("residents.json", []).filter(r => r.active !== false).map(r => r.slug), ...Object.keys(over)]);
  const now = Date.now();
  const due = SETS.filter(s => !residents.has(s.slug) && s.start > now - LOOKBACK && setEnd(s) + WAIT < now);
  console.log(`${due.length} finished guest set(s) in the last 3 days.`);
  for (const s of due) {
    if (await getDoc(`recaps/${s.id}`)) continue;            // already sent (by hand or earlier)
    const g = await getDoc(`guests/${s.slug}`);
    if (!g || !g.email) { console.log(`${s.name}: no email saved, skipping (the admin page has the link to copy).`); continue; }
    const items = setItems(s, chatItems(await getRT(`chat/${s.id}`)), ARCHIVE), st = stats(items);
    if (!st.total) { console.log(`${s.name}: nobody wrote during the set, no recap email.`); continue; }
    const link = `${SITE}recap/?set=${encodeURIComponent(s.id)}`;
    await sendMail(g.email, recapMail({ name: s.name, when: fmtDay(s.start), stats: st, top: highlights(items, 3), link, site: SITE, days: RECAP_DAYS }), "recap");
    await setDoc(`recaps/${s.id}`, { to: g.email, slug: s.slug, name: s.name, total: st.total, auto: true, t: new Date() });
    console.log(`${s.name}: recap with ${st.total} reactions sent.`);
  }
}

async function digest() {
  const now = Date.now(), people = (await listDocs("access")).filter(a => a.slug && a.email && !a.disabled && a.digest !== false);
  const oldest = Math.min(now - 86400000, ...people.map(a => a.digestAt || 0).filter(Boolean));
  const q = await fs(":runQuery", { method: "POST", body: { structuredQuery: { from: [{ collectionId: "inbox" }],
    where: { fieldFilter: { field: { fieldPath: "t" }, op: "GREATER_THAN", value: { timestampValue: new Date(Math.max(oldest, now - 7 * 86400000)).toISOString() } } } } } });
  const inbox = (q || []).filter(x => x.document).map(x => ({ ...fields(x.document.fields) }));
  for (const a of people) {
    const since = Math.max(a.digestAt || now - 86400000, now - 7 * 86400000);
    const mine = SETS.filter(s => s.slug === a.slug && setEnd(s) > since - 86400000);
    let items = [];
    for (const s of mine) items.push(...setItems(s, chatItems(await getRT(`chat/${s.id}`)), ARCHIVE));
    items.push(...inbox.filter(m => m.slug === a.slug).map(m => ({ n: String(m.n || ""), m: String(m.m || ""), t: m.t, src: "site" })));
    items = items.filter(m => m.t > since);
    if (items.length) {
      await sendMail(a.email, digestMail({ name: a.name, count: items.length, top: highlights(items, 3), site: SITE }), "digest");
      console.log(`${a.name}: digest with ${items.length} new message(s).`);
    }
    await fs(`/access/${a.id}`, { method: "PATCH", query: "?updateMask.fieldPaths=digestAt", body: { fields: { digestAt: toFS(new Date(now)) } } });
  }
}

try { process.argv[2] === "digest" ? await digest() : await recaps(); }
catch (e) { console.error(e.message || e); process.exit(1); }
