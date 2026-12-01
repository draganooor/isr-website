// Resident inbox ("trophy room"): everything listeners wrote to the DJ, from every source, kept for good.
// - live chat on the website during each set (Realtime Database, written by ../chat.js)
// - comments on the #isrlive Instagram post during each set (../instagram-archive.json)
// - messages sent from the DJ's page on the website (Firestore collection `inbox`)
// On top: totals and trophies, a story picture per set, and the daily email switch.
import { app, db, fsM, $, esc, residents, fbPhoto } from "./fb.js";
import { setWords, chatItems, igItems, setItems, highlights, stats, people, fmtDay, fmtHM, plural, ICON } from "./sets.js";
import { storyImage, shareOrSave } from "./story.js";
const rt = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");
const base = rt.getDatabase(app);

const seenKey = slug => "isr-chat-seen-" + slug;
const getSeen = slug => { try { return +localStorage.getItem(seenKey(slug)) || 0; } catch (e) { return 0; } };
const setSeen = (slug, t) => { try { localStorage.setItem(seenKey(slug), String(t)); } catch (e) {} };
const n0 = n => n.toLocaleString("en-GB");

const BADGES = [
  { k: "first", icon: "✨", name: "First reaction", hint: "A listener wrote during your set", ok: s => s.total >= 1 },
  { k: "r100", icon: "🔥", name: "100 reactions", hint: "Across all your sets", ok: s => s.total >= 100 },
  { k: "r1000", icon: "🏆", name: "1,000 reactions", hint: "Across all your sets", ok: s => s.total >= 1000 },
  { k: "s5", icon: "🎧", name: "5 sets", hint: "Sets with the live chat open", ok: s => s.sets >= 5 },
  { k: "s25", icon: "💿", name: "25 sets", hint: "Sets with the live chat open", ok: s => s.sets >= 25 },
  { k: "crowd", icon: "🙌", name: "Full room", hint: "25 listeners wrote in one set", ok: s => s.bestPeople >= 25 },
  { k: "ig", icon: "📸", name: "Insta crowd", hint: "50 comments on Instagram", ok: s => s.ig >= 50 },
  { k: "fan", icon: "💌", name: "Fan mail", hint: "A message from your page", ok: s => s.fan >= 1 },
];

let off = null;
export function watchInbox(acc, uid) {
  if (off) { off(); off = null; }
  const slug = acc.slug, tab = $("[data-tab=inbox]");
  let sets = {}, msgs = {}, ig = [], fan = [], subs = {}, photo = "", digestOn = acc.digest !== false;
  const seen0 = getSeen(slug); // "new" marks stay until the next visit

  const draw = () => {
    const list = Object.entries(sets).sort((a, b) => b[1].start - a[1].start);
    const per = list.map(([id, s]) => ({ id, s, items: setItems(s, msgs[id] || [], ig) }));
    const all = per.flatMap(p => p.items), st = stats(all);
    const best = per.reduce((b, p) => p.items.length > (b ? b.items.length : -1) ? p : b, null);
    const T = { total: st.total + fan.length, sets: per.length, ig: st.ig, fan: fan.length, bestPeople: Math.max(0, ...per.map(p => people(p.items))) };
    const fresh = all.filter(m => m.t > seen0).length + fan.filter(m => m.t > seen0).length;
    tab.textContent = fresh ? `Inbox (${fresh} new)` : "Inbox";

    $("#tTotal").textContent = n0(T.total);
    $("#tSets").textContent = n0(T.sets);
    $("#tPeople").textContent = n0(people([...all, ...fan]));
    $("#tBest").textContent = best && best.items.length ? n0(best.items.length) : "–";
    $("#tBestWhen").textContent = best && best.items.length ? fmtDay(best.s.start) : "best set";
    $("#badges").innerHTML = BADGES.map(b => { const ok = b.ok(T); return `<li class="${ok ? "won" : ""}" title="${esc(b.hint)}"><span>${b.icon}</span><b>${esc(b.name)}</b><small>${ok ? "Unlocked" : esc(b.hint)}</small></li>`; }).join("");

    $("#fanList").innerHTML = fan.map(m => `<li class="${m.t > seen0 ? "fresh" : ""}">${ICON.site}<b>${esc(m.n)}</b> ${esc(m.m)} <time>${esc(fmtDay(m.t))} · ${esc(fmtHM(m.t))}</time>
      <span class="ops"><button class="linkbtn" data-fanstory="${esc(m.id)}">Story</button> <button class="linkbtn" data-fandel="${esc(m.id)}">Delete</button></span></li>`).join("")
      || '<li class="mute">No messages yet. Listeners can write to you from your page on our website.</li>';

    $("#chatList").innerHTML = per.map(({ id, s, items }, i) => {
      const n = items.filter(m => m.t > seen0).length;
      return `<li><details${i === 0 || n ? " open" : ""}><summary><h3>${esc(fmtDay(s.start))} · ${esc(fmtHM(s.start))}${s.end ? "–" + esc(fmtHM(s.end)) : ""}
        <span class="pill">${plural(items.length, "reaction")}</span>${n ? `<span class="pill new">${n} new</span>` : ""}</h3></summary>
        ${items.length ? `<ul class="msgs">${items.map(m => `<li${m.t > seen0 ? ' class="fresh"' : ""}>${ICON[m.src] || ""}<b>${esc(m.n)}</b> ${esc(m.m)} <time>${esc(fmtHM(m.t))}</time></li>`).join("")}</ul>
          <div class="actions"><button class="btn ghost" data-setstory="${esc(id)}">Story picture of this set</button></div>`
          : '<p class="mute small">Nobody wrote during this set.</p>'}</details></li>`;
    }).join("") || '<li class="mute">No live sets with chat yet. The chat opens on the website while your show is on air.</li>';
    PER = per;
  };
  let PER = [];

  // sets and their chat
  const q = rt.query(rt.ref(base, "sets"), rt.orderByChild("slug"), rt.equalTo(slug));
  const unSets = rt.onValue(q, snap => {
    sets = {}; snap.forEach(c => { const v = c.val(); if (v && typeof v.start === "number") sets[c.key] = v; });
    for (const id of Object.keys(sets)) if (!subs[id]) subs[id] = rt.onValue(rt.ref(base, "chat/" + id), s => { msgs[id] = chatItems(s.val()); draw(); });
    draw();
  }, () => { $("#chatList").innerHTML = '<li class="mute">The chat archive could not be loaded right now.</li>'; });
  // Instagram comments + moderation words
  Promise.all([fetch("../instagram-archive.json", { cache: "no-store" }).then(r => r.ok ? r.json() : []).catch(() => []),
    fetch("../moderation.json", { cache: "no-store" }).then(r => r.ok ? r.json() : {}).catch(() => ({}))]).then(([l, mod]) => {
    setWords(mod.words); ig = igItems(l);
    for (const id of Object.keys(sets)) rt.get(rt.ref(base, "chat/" + id)).then(s => { msgs[id] = chatItems(s.val()); draw(); }).catch(() => {});
    draw();
  });
  // messages from the DJ's page
  const unFan = fsM.onSnapshot(fsM.query(fsM.collection(db, "inbox"), fsM.where("slug", "==", slug)), s => {
    fan = s.docs.map(d => { const v = d.data(); return { id: d.id, n: String(v.n || ""), m: String(v.m || ""), t: v.t?.toMillis ? v.t.toMillis() : 0, src: "site" }; }).sort((a, b) => b.t - a.t);
    draw();
  }, () => { $("#fanList").innerHTML = '<li class="mute">Messages from your page will show up here soon.</li>'; });
  residents().then(l => { const r = l.find(x => x.slug === slug); photo = r ? (fbPhoto(r.photoUrl) || (r.photo ? "../" + r.photo : "")) : ""; }).catch(() => {});

  // daily email switch
  const box = $("#digest"); box.checked = digestOn;
  const onDigest = async () => {
    box.disabled = true;
    try { await fsM.updateDoc(fsM.doc(db, "access", uid), { digest: box.checked }); $("#digestMsg").textContent = box.checked ? "Saved. You'll get a short email on days with new messages." : "Saved. No daily emails."; $("#digestMsg").className = "msg ok"; }
    catch (e) { box.checked = !box.checked; $("#digestMsg").textContent = "Couldn't save that right now."; $("#digestMsg").className = "msg err"; }
    box.disabled = false;
  };
  box.addEventListener("change", onDigest);

  const story = async (big, label, when, quote, file) => shareOrSave(await storyImage({ name: acc.name, big, label, when, quote, logo: "../img/logo-512.png", photo }), file);
  const onClick = async e => {
    const t = e.target.closest("button"); if (!t) return;
    const d = t.dataset;
    if (d.setstory) {
      const p = PER.find(x => x.id === d.setstory); if (!p) return;
      t.disabled = true;
      await story(n0(p.items.length), `${p.items.length === 1 ? "reaction" : "reactions"} to my set on Ibiza Stardust Radio`, fmtDay(p.s.start), highlights(p.items, 1)[0] || null, `isr-${slug}-${p.s.start}.png`).catch(() => {});
      t.disabled = false;
    }
    if (d.fanstory) {
      const m = fan.find(x => x.id === d.fanstory); if (!m) return;
      await story("💌", "a message from a listener", fmtDay(m.t), { n: m.n, m: m.m }, `isr-${slug}-message.png`).catch(() => {});
    }
    if (d.fandel && confirm("Delete this message?")) await fsM.deleteDoc(fsM.doc(db, "inbox", d.fandel)).catch(() => alert("Couldn't delete it right now."));
  };
  $("#inboxPanel").addEventListener("click", onClick);
  // opening the tab marks everything as read (the "new" marks stay visible until the next visit)
  const mark = () => setSeen(slug, Date.now());
  tab.addEventListener("click", mark);
  off = () => { unSets(); unFan(); Object.values(subs).forEach(f => f()); tab.removeEventListener("click", mark); box.removeEventListener("change", onDigest); $("#inboxPanel").removeEventListener("click", onClick); };
}
export function stopInbox() { if (off) { off(); off = null; } }
