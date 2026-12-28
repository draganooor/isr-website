// Blackboard in the residents' community (Dragan 22.12.2026): residents post an offer when they look for DJs for a festival,
// a party or a line-up. Whoever taps "I'm interested" lands in the group chat of that offer, together with its author and
// everybody else who is interested. The chat itself is the community chat (portal/community.js, "bd_" + offer id).
//
// Firestore board/{id} (rules in firestore.rules, "board"):
//   uid, slug, name, isr   who posted it (isr: Ibiza Stardust Radio)
//   text                   the first line is the title, the rest the description. One field, so the check, the translation
//                          and "edited" work exactly like for a chat message (chk, ok, why, tr, trLang, trSrc)
//   kind                   festival | party | lineup | other
//   date, place            optional: YYYY-MM-DD and free text
//   closed                 true once the author has found somebody: only the people in its chat still see it
//   m [ids], n {id: name}, s {id: slug}, lt, lu, r, a   the group chat, like a direct message conversation; m[0] = author
// An offer whose date has passed disappears by itself for everybody who isn't in its chat.
// Texts of the DJs are never changed.
import { db, fsM, esc, st, stM } from "./fb.js";

const KINDS = { festival: ["🎪", "Festival"], party: ["🎉", "Party"], lineup: ["🎛️", "Line-up"], other: ["✨", "Other"] };
const MAX = 200; // offers loaded at most, newest first
const TITLE = 100, TEXT = 1500, PLACE = 100;

// c: see the call in portal/community.js
export function startBoard(c) {
  const { box, me, acc, admin, RO, MY, t, LOC, tz } = c;
  let offers = null, failed = false, un = null, editing = null, formOpen = false, busy = false;
  const split = s => { const i = String(s).indexOf("\n"); return i < 0 ? [String(s), ""] : [s.slice(0, i), s.slice(i + 1)]; };
  const title = o => split(c.trOf(o) || o.text)[0];
  const today = () => new Date().toLocaleDateString("en-CA", tz); // YYYY-MM-DD in Ibiza
  const mine = o => admin ? !!o.isr : o.uid === me.uid;
  const inChat = o => (o.m || []).includes(MY);
  const over = o => !!o.closed || (!!o.date && o.date < today());
  const shown = o => typeof o.text === "string" && (mine(o) || admin || (o.chk && o.ok !== true ? false : inChat(o) || !over(o)));
  const when = d => new Date(d + "T12:00:00Z").toLocaleDateString(LOC, { timeZone: "UTC", weekday: "short", day: "numeric", month: "long", year: "numeric" });

  box.innerHTML = `${RO ? "" : `<div class="actions bnew"><button type="button" class="btn" data-new>＋ ${esc(t("New offer"))}</button></div>
    <form class="bform hidden">
      <div class="bkinds" role="radiogroup">${Object.entries(KINDS).map(([k, [ic, l]], i) => `<label><input type="radio" name="kind" value="${k}"${i ? "" : " checked"}><span>${ic} ${esc(t(l))}</span></label>`).join("")}</div>
      <label>${esc(t("Title"))}<input name="title" maxlength="${TITLE}" required></label>
      <label>${esc(t("Description"))}<textarea name="text" rows="4" maxlength="${TEXT}"></textarea></label>
      <div class="brow"><label>${esc(t("Date (optional)"))}<input type="date" name="date"></label><label>${esc(t("Place (optional)"))}<input name="place" maxlength="${PLACE}"></label></div>
      <div class="actions"><button class="btn">${esc(t("Publish"))}</button><button type="button" class="btn ghost" data-cancel>${esc(t("Close"))}</button></div>
    </form>`}<p class="msg bnote" aria-live="polite"></p><ul class="list boffers"></ul>`;
  const form = box.querySelector("form"), note = box.querySelector(".bnote"), ul = box.querySelector(".boffers");
  const setNote = (s, k = "err") => { note.textContent = s; note.className = "msg bnote " + (s ? k : ""); };
  const failText = err => err.code === "permission-denied" ? t("You can't write in the community right now.") : (err.message || String(err));

  function offerHtml(o) {
    const [ic, l] = KINDS[o.kind] || KINDS.other, p = o.isr ? null : c.person(o), n = Math.max(0, (o.m || []).length - 1);
    const text = split(c.trOf(o) || o.text)[1].trim(), own = mine(o), live = !o.chk || o.ok === true, joined = inChat(o);
    const who = `data-who="${esc(o.uid)}" data-slug="${esc(o.slug || "")}"`;
    const btns = [];
    if (!RO && live) {
      if (joined && (!own || n)) btns.push(`<button type="button" class="btn" data-b="chat">💬 ${esc(t("Open chat"))}${c.unread(o) ? '<span class="cdot" aria-hidden="true"></span>' : ""}</button>`);
      if (!joined && !over(o)) btns.push(`<button type="button" class="btn" data-b="join">🙌 ${esc(t("I'm interested"))}</button>`);
      if (joined && !own) btns.push(`<button type="button" class="btn ghost" data-b="leave">${esc(t("No longer interested"))}</button>`);
    }
    if (own) {
      btns.push(`<button type="button" class="btn ghost" data-b="edit">${esc(t("Edit"))}</button>`);
      if (live) btns.push(`<button type="button" class="btn ghost" data-b="close">${esc(t(o.closed ? "Reopen offer" : "Close offer"))}</button>`);
    }
    if (admin || (own && !n)) btns.push(`<button type="button" class="btn ghost" data-b="del">${esc(t("Delete"))}</button>`);
    return `<li class="boffer${o.closed ? " closed" : ""}" data-id="${esc(o.id)}">
      <div class="bmeta"><span class="pill new">${ic} ${esc(t(l))}</span>${o.closed ? `<span class="pill">${esc(t("Closed"))}</span>` : ""}${o.date ? `<span>📅 ${esc(when(o.date))}</span>` : ""}${o.place ? `<span>📍 ${esc(o.place)}</span>` : ""}</div>
      <h3>${esc(title(o))}</h3>
      ${text ? `<div class="ctext">${c.fmt(text)}</div>` : ""}
      ${live ? "" : o.ok === false ? (admin ? `<p class="small"><span class="pill late">Blockiert${o.why ? ": " + esc(o.why) : ""}</span></p>` : `<p class="msg err small">${esc(t("This message can't be posted in the community."))}</p>`)
        : `<p class="mute small">${esc(t("Your offer is being checked. The others will see it in a few seconds."))}</p>`}
      <div class="bfoot"><button type="button" class="cavb"${o.isr ? " disabled" : " " + who}>${o.isr ? '<img class="cav" src="../img/favicon-64.png" alt="">' : c.avatar(p, o.name)}<span class="cname">${esc(o.isr ? c.ISR_NAME : o.name)}</span></button>${n ? `<span class="mute small">🙌 ${esc(t("Interested: {n}", { n }))}</span>` : ""}</div>
      ${btns.length ? `<div class="actions">${btns.join("")}</div>` : ""}</li>`;
  }
  function draw() {
    if (box.classList.contains("hidden")) return;
    if (failed) { ul.innerHTML = `<li class="mute">${esc(t("The community could not be loaded right now."))}</li>`; return; }
    if (!offers) { ul.innerHTML = `<li class="mute">${esc(t("Loading…"))}</li>`; return; }
    // news in an own chat first, open offers next (newest on top), finished ones last
    const rank = o => inChat(o) && c.unread(o) ? 0 : over(o) ? 2 : 1;
    ul.innerHTML = offers.filter(shown).sort((a, b) => rank(a) - rank(b)).map(offerHtml).join("") || `<li class="mute">${esc(t("No offers yet."))}</li>`;
  }
  function watch() {
    if (un) return;
    failed = false;
    un = fsM.onSnapshot(fsM.query(fsM.collection(db, "board"), fsM.orderBy("t", "desc"), fsM.limit(MAX)), s => {
      offers = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })); draw();
    }, () => { un = null; failed = true; draw(); });
  }

  // ---- write or edit an offer ----
  function openForm(o) {
    if (!form) return;
    editing = o || null; formOpen = true; form.reset(); setNote("");
    if (o) {
      const [ti, tx] = split(o.text);
      form.elements.title.value = ti; form.elements.text.value = tx; form.elements.date.value = o.date || ""; form.elements.place.value = o.place || "";
      form.elements.kind.value = KINDS[o.kind] ? o.kind : "other";
    }
    form.elements.date.min = o && o.date && o.date < today() ? o.date : today();
    form.querySelector(".btn").textContent = t(o ? "Save" : "Publish");
    form.classList.remove("hidden"); box.querySelector(".bnew").classList.add("hidden");
    form.scrollIntoView({ block: "nearest" }); form.elements.title.focus();
  }
  function closeForm() { formOpen = false; editing = null; form.classList.add("hidden"); box.querySelector(".bnew").classList.remove("hidden"); }
  form?.addEventListener("submit", async e => {
    e.preventDefault();
    if (busy) return;
    const f = form.elements, ti = f.title.value.trim(), tx = f.text.value.trim(), text = tx ? ti + "\n" + tx : ti;
    if (!ti) return f.title.focus();
    if (!c.canWrite()) return setNote(t("You can't write in the community right now."));
    const data = { text, kind: f.kind.value, date: f.date.value, place: f.place.value.trim() }, now = fsM.serverTimestamp();
    // the same quick word check as in the chat; the real check runs on the server (scripts/community_moderate.py)
    const why = admin ? "" : c.ruleHit(text + "\n" + data.place), btn = form.querySelector(".btn");
    const report = extra => fsM.addDoc(fsM.collection(db, "communityBlocked"), { uid: me.uid, slug: acc.slug, name: acc.name, ch: "boardpost", text: text.slice(0, 2000), why, ...extra, t: now }).catch(() => {});
    busy = true; btn.disabled = true;
    try {
      if (editing) {
        if (why) { report({}); throw new Error(t("This message can't be posted in the community.")); }
        await fsM.updateDoc(fsM.doc(db, "board", editing.id), { ...data, edited: now, ...(admin ? {} : { chk: true, ok: fsM.deleteField(), why: fsM.deleteField() }) });
      } else {
        const name = admin ? c.ISR_NAME : acc.name, slug = admin ? "" : acc.slug;
        const d = { uid: me.uid, slug, name, ...data, m: [MY], n: { [MY]: name }, s: { [MY]: slug }, r: {}, t: now, a: now, ...(admin ? { isr: true } : { chk: true }) };
        if (why) { d.ok = false; d.why = why; }
        const r = await fsM.addDoc(fsM.collection(db, "board"), d);
        if (why) report({ msg: r.id });
      }
      // new offer: the mark on the tab for the others; also wakes the server's check right away
      const lr = fsM.doc(db, "communityMeta", "last"), key = editing ? "dm" : "board";
      (admin ? fsM.setDoc(lr, { [key]: now }, { merge: true }) : fsM.updateDoc(lr, { [key]: now })).catch(() => {});
      closeForm(); setNote("");
    } catch (err) { setNote(failText(err)); }
    busy = false; btn.disabled = false;
  });

  // ---- buttons ----
  async function join(o) {
    if (!c.canWrite()) return setNote(t("You can't write in the community right now."));
    const now = fsM.serverTimestamp(), name = admin ? c.ISR_NAME : acc.name, slug = admin ? "" : acc.slug;
    await fsM.updateDoc(fsM.doc(db, "board", o.id), { m: fsM.arrayUnion(MY), ["n." + MY]: name, ["s." + MY]: slug, lt: now, lu: MY, a: now, ["r." + MY]: now });
    // the first line of the chat for everybody in it; the author gets a push message for it
    await fsM.addDoc(fsM.collection(db, "board", o.id, "msgs"), { uid: me.uid, slug, name, text: "", join: true, t: now, ...(admin ? { isr: true } : {}) }).catch(err => console.warn("board", err));
    c.chat({ ...o, m: [...(o.m || []), MY], n: { ...o.n, [MY]: name }, s: { ...o.s, [MY]: slug } });
  }
  async function remove(o) {
    if (admin) { // the chat and its photos go with it
      const s = await fsM.getDocs(fsM.collection(db, "board", o.id, "msgs"));
      for (const d of s.docs) {
        if (d.data().img?.path) stM.deleteObject(stM.ref(st, d.data().img.path)).catch(() => {});
        await fsM.deleteDoc(d.ref);
      }
    }
    await fsM.deleteDoc(fsM.doc(db, "board", o.id));
  }
  box.addEventListener("click", async e => {
    if (e.target.closest("[data-new]")) return openForm(null);
    if (e.target.closest("[data-cancel]")) { setNote(""); return closeForm(); }
    const w = e.target.closest("[data-who]"); if (w) return c.profile(w.dataset.who, w.dataset.slug);
    const b = e.target.closest("[data-b]"), o = b && (offers || []).find(x => x.id === b.closest("[data-id]").dataset.id);
    if (!o || busy) return;
    const a = b.dataset.b, ref = fsM.doc(db, "board", o.id);
    if (a === "chat") return c.chat(o);
    if (a === "edit") return openForm(o);
    if (a === "del" && !confirm(t("Delete this offer?"))) return;
    busy = true; b.disabled = true; setNote("");
    try {
      if (a === "join") await join(o);
      if (a === "leave") await fsM.updateDoc(ref, { m: fsM.arrayRemove(MY) });
      if (a === "close") await fsM.updateDoc(ref, { closed: !o.closed });
      if (a === "del") await remove(o);
    } catch (err) { setNote(failText(err)); }
    busy = false; draw();
  });

  return {
    show() { watch(); draw(); c.load().then(draw).catch(() => {}); },
    draw,
    title,
    // names of the people in the group chat, the author first
    members: o => (o.m || []).map(id => id === "isr" ? c.ISR_NAME : c.person({ uid: id, slug: o.s?.[id] })?.name || o.n?.[id] || "?").join(", "),
    stop() { un?.(); un = null; },
  };
}
