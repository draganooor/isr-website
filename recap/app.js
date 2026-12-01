// Public recap page for one set: recap/?set=<set id>. No login: guest DJs get the link by email (or WhatsApp) after their set.
// Reads the set and its chat straight from the Realtime Database (public read, see firebase-rules.json) and the Instagram
// comments from ../instagram-archive.json. A guest's recap stays open for 30 days; residents keep everything in their inbox.
import { setWords, chatItems, igItems, setItems, highlights, stats, recapOpen, validSetId, fmtDay, fmtHM, plural, esc, ICON, RECAP_DAYS } from "../portal/sets.js";
import { storyImage, shareOrSave } from "../portal/story.js";

const $ = s => document.querySelector(s);
const show = id => ["loading", "missing", "recap"].forEach(x => $("#" + x).classList.toggle("hidden", x !== id));
const getJSON = u => fetch(u, { cache: "no-store" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const initials = s => String(s).replace(/^dj\s+/i, "").split(/\s+/).map(w => w[0] || "").join("").slice(0, 2).toUpperCase();
const fbUrl = u => typeof u === "string" && u.startsWith("https://firebasestorage.googleapis.com/") ? u : "";

const SET = new URLSearchParams(location.search).get("set") || "";
let cfg = null;

async function residentFor(slug) {
  const [list, over] = await Promise.all([
    getJSON("../residents.json").catch(() => []),
    getJSON(`https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/public/residents?key=${cfg.apiKey}`)
      .then(d => JSON.parse(d.fields.data.stringValue || "{}")).catch(() => ({})),
  ]);
  const r = list.find(x => x.slug === slug && x.active !== false);
  if (r) return { ...r, ...(over[slug] || {}) };
  return over[slug] && over[slug].name ? { slug, ...over[slug] } : null;
}

async function main() {
  if (!validSetId(SET)) return show("missing");
  const conf = await getJSON("../chat-config.json").catch(() => ({}));
  cfg = conf.firebase;
  if (!cfg || !cfg.databaseURL) return show("missing");
  const DB = cfg.databaseURL.replace(/\/$/, "");
  const [set, chat, archive, mod] = await Promise.all([
    getJSON(`${DB}/sets/${SET}.json`).catch(() => null),
    getJSON(`${DB}/chat/${SET}.json`).catch(() => null),
    getJSON("../instagram-archive.json").catch(() => []),
    getJSON("../moderation.json").catch(() => ({})),
  ]);
  if (!set || typeof set.start !== "number") return show("missing");
  setWords(mod.words);
  const res = await residentFor(set.slug);
  const name = res ? res.name : set.name;
  const items = setItems(set, chatItems(chat), igItems(archive)), st = stats(items), top = highlights(items, 3);
  const photo = res ? (fbUrl(res.photoUrl) || (res.photo ? "../" + res.photo : "")) : "";

  document.title = `${name} · Set recap · Ibiza Stardust Radio`;
  $("#name").textContent = name;
  $("#role").textContent = (res ? "Resident set" : "Guest set") + " · Ibiza Stardust Radio";
  $("#when").textContent = `${fmtDay(set.start)} · ${fmtHM(set.start)}${set.end ? "–" + fmtHM(set.end) : ""}`;
  const av = $("#av"); av.style.setProperty("--h", hue(name));
  av.innerHTML = photo ? `<img src="${esc(photo)}" alt="">` : esc(initials(name));

  const open = res || recapOpen(set);
  $("#residentNote").classList.toggle("hidden", !res);
  $("#upgrade").classList.toggle("hidden", !!res);
  $("#expired").classList.toggle("hidden", open);
  $("#open").classList.toggle("hidden", !open);
  $("#jName").value = name;
  show("recap");
  if (!open) return;

  $("#sTotal").textContent = st.total.toLocaleString("en-GB");
  $("#sPeople").textContent = st.people.toLocaleString("en-GB");
  $("#sIg").textContent = st.ig.toLocaleString("en-GB");
  if (!res) {
    const left = Math.max(1, Math.ceil((set.start + RECAP_DAYS * 86400000 - Date.now()) / 86400000));
    $("#closes").textContent = `This page stays open for ${plural(left, "more day")}. Residents keep every reaction for good.`;
  }
  $("#topCard").classList.toggle("hidden", !top.length);
  $("#top").innerHTML = top.map(m => `<li>“${esc(m.m)}”<small>${m.src === "ig" ? ICON.ig : ICON.chat} ${esc(m.n)}</small></li>`).join("");
  $("#all").innerHTML = items.map(m => `<li>${ICON[m.src] || ""}<b>${esc(m.n)}</b> ${esc(m.m)} <time>${esc(fmtHM(m.t))}</time></li>`).join("")
    || '<li class="mute">Nobody wrote in the chat during this set. The music still reached everyone who tuned in.</li>';

  // story picture
  const story = () => storyImage({
    name, big: st.total.toLocaleString("en-GB"),
    label: st.total ? `${st.total === 1 ? "reaction" : "reactions"} to my set on Ibiza Stardust Radio` : "thank you for tuning in to my set",
    when: fmtDay(set.start), quote: top[0] || null, logo: "../img/logo-512.png", photo,
  });
  let blob = null;
  story().then(b => { blob = b; $("#storyImg").src = URL.createObjectURL(b); }).catch(() => $("#storyCard").classList.add("hidden"));
  $("#storyBtn").addEventListener("click", async () => {
    blob = blob || await story();
    const r = await shareOrSave(blob, `isr-${set.slug}-recap.png`);
    $("#storyMsg").textContent = r === "saved" ? "Saved. Post it to your story and tag @ibizastardustradio." : r === "shared" ? "Nice! Thanks for sharing." : "";
    $("#storyMsg").className = "msg ok";
  });
}

// "Become a resident": the request lands in the admin page (Firestore collection `requests`, anyone may create one, see firestore.rules)
$("#joinBtn").addEventListener("click", () => { $("#joinForm").classList.remove("hidden"); $("#joinBtn").classList.add("hidden"); $("#jEmail").focus(); });
$("#joinForm").addEventListener("submit", async e => {
  e.preventDefault();
  const out = $("#jMsgOut"), btn = $("#jBtn");
  const v = id => $(id).value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("#jEmail"))) { out.textContent = "Please check your email address."; out.className = "msg err"; return; }
  btn.disabled = true; out.textContent = "Sending…"; out.className = "msg";
  const S = x => ({ stringValue: x });
  try {
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/requests?key=${cfg.apiKey}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { name: S(v("#jName").slice(0, 60)), email: S(v("#jEmail").slice(0, 120).toLowerCase()), instagram: S(v("#jIg").slice(0, 60)),
        msg: S(v("#jMsg").slice(0, 1000)), set: S(SET), status: S("new"), t: { timestampValue: new Date().toISOString() } } }),
    });
    if (!r.ok) throw new Error(r.status);
    $("#joinForm").innerHTML = '<p class="msg ok" style="font-size:17px">Thank you! We got your message and will get back to you soon.</p>';
  } catch (err) {
    out.innerHTML = 'That didn\'t work right now. Please message us on <a href="https://www.instagram.com/ibizastardustradio">Instagram</a> instead.'; out.className = "msg err";
    btn.disabled = false;
  }
});

main().catch(() => show("missing"));
