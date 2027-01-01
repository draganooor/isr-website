// Guest version of Mission Control (Dragan 15.12.2026). Accepted guest DJs get their own login (access/{uid}.role "guest",
// made with the personal key from their acceptance mail, resident/app.js). They see the whole Mission Control, but only two
// tabs work: "Book Your Slot" (their one guest slot, or the Supporter slot after a donation) and "Push Message" (one-time PayPal payment per push, no credits).
// Every other tab carries an "Only for Residents" stamp and shows what Resident DJs can do there. Residency is by invitation:
// we show it, we don't offer it. Once ISR has invited the guest (guests/{gid}.residentInviteAt, the invitation mail from
// scripts/resident_invites.py), a card above the tabs and every locked tab offer "Become a Resident" (Dragan 16.12.2026):
// it opens the residencies right here (Dragan 20.12.2026, was our page /join/), and "Take a look inside" switches to the
// resident Mission Control to read (resident/app.js startPeek); joining with the email of this login turns it into a resident login
// (scripts/patreon_logins.py). Guest slots stay strictly apart from resident slots (guestBook keys, firestore.rules).
// Booking: guests/{gid} (readable by this login) holds bookKey (guest slot) and, after a donation, supporterKey: the
// Supporter key always wins, so the calendar switches by itself once paypal_donations.py (or ISR on the admin page) has
// matched the donation. Before a guest books the free guest slot, we point out the donation once more (Dragan 15.12.2026);
// the donation tiers are never named.
// Before the acceptance (Dragan 23.12.2026): DJs get this area right after sending their mix on /guest (access.via "submission",
// no booking key). They see the status of their submission instead of the calendar, no push tab, and the locked tabs. A
// rejection is shown only here (admin/guests.js sends no mail then); an acceptance also goes out by mail. As soon as a mix is
// accepted, the calendar opens by itself. The texts are in guest/lang/ (gt).
import { db, fsM, $, esc, upload, shrink, typeOf, safeName, setMsg, niceError } from "../portal/fb.js";
import { toJpeg, pickPhoto } from "../portal/photojpeg.js?v=1";
import { t, LOC } from "./i18n.js?v=98";
import { t as gt } from "../guest/i18n.js?v=14";
import { t as shopT } from "../gift/i18n.js?v=3";
import { DAMAGED } from "../portal/mp3scan.js?v=1";
import { mountBooking } from "../guest/booking.js?v=7";
import { GUEST_MAIL } from "../portal/guest-mail.js?v=6";

// what Resident DJs get on each tab a guest can't use: name, then one paragraph per text. A new resident feature belongs here
// too, or guests never see it (Dragan 29.12.2026). "Invite friends" stays away from guests on purpose (Dragan 21.12.2026).
export const LOCKED = {
  shows: ["Your Shows", "Upload a new show for every slot, with your own Instagram caption, and choose when your promo goes out on @ibizastardustradio.",
    "Add your own cover if you like. After the broadcast, your show can also go to our Mixcloud channel and, depending on the residency, to SoundCloud."],
  chat: ["Your Chat", "Read everything your listeners wrote in the live chat during your shows."],
  community: ["Community", "Chat with all Resident DJs of Ibiza Stardust Radio, find partners for collabs and get our news first.",
    "Everyone writes and reads in their own language, messages are translated automatically."],
  residents: ["Residents", "Get to know all Resident DJs, with their photos and profiles."],
  "g-dms": ["Direct messages", "Write to any Resident DJ directly, each in your own language, and chat with the ISR team."],
  "g-board": ["Blackboard", "Is someone looking for DJs for a party, a festival or a line-up? Resident DJs post their gig offers here, and everyone interested gets a group chat."],
  "g-wheel": ["Prize wheel", "Spin once a month for extra slots, push messages, shop vouchers and more."],
  page: ["Your Page", "Your own page on our website, with bio, photos, links and a follow button: your fans get a push message when you go live.",
    "Upload up to 5 photos and choose which one your page shows."],
  tracks: ["Your Tracks", "Send your own productions for our daily rotation and see how often they were played."],
  archive: ["Your Show Archive", "All your past shows in a player on your resident page, for your fans to listen again."],
  merch: ["ISR Shop", "Resident DJs also get personal merch here: shirts, hoodies, caps and more with their own DJ name."],
  gift: ["Shop voucher", "Family and friends can give you a shop voucher with a gift card through your personal link."],
};
// guests see ISR Shop once it takes orders (OPEN in scripts/merch_orders.py) and Shop voucher once it is open (OPEN in scripts/gifts.py)
function shopTabs() {
  for (const [tab, doc] of [["merch", "merchShop"], ["gift", "giftShop"]]) fsM.getDoc(fsM.doc(db, "public", doc)).then(d => {
    const b = document.querySelector(`.tabs [data-tab="${tab}"]`);
    if (!d.data()?.open || !$("#portal").classList.contains("guest")) return;
    if (tab === "gift") b.textContent = shopT("Shop voucher");
    b.classList.remove("hidden");
  }).catch(e => console.warn(doc, e));
}
export const STAMP = () => t("Only for Residents");

export function lockedPanel(tab) {
  const [name, ...what] = LOCKED[tab] || [""];
  return `<div class="stampwrap"><h2>${esc(tab === "gift" ? shopT(name) : t(name))}</h2>${what.map(x => `<p>${esc(t(x))}</p>`).join("")}<span class="stamp" aria-hidden="true">${esc(STAMP())}</span></div>
    <p class="mute small">${esc(t("This area is for the Resident DJs of Ibiza Stardust Radio. Residency is by invitation only."))}</p>
    ${invited() ? `<div class="actions"><button type="button" class="btn" data-pvtiers>${esc(t("Become a Resident"))}</button>
    <button type="button" class="btn ghost" data-peek>${esc(t("Take a look inside"))}</button></div>` : ""}`;
}

let KEY = "", GDOC = null, CFG = null, BOOKED = null, EMAIL = "";
const invited = () => !!GDOC?.residentInviteAt;

// the invitation card above the tabs, only after ISR invited this guest
function invite() {
  const box = $("#residentInvite"); if (!box) return;
  box.classList.toggle("hidden", !invited());
  if (!invited()) return;
  box.innerHTML = `<h2>${esc(t("You're invited to become a Resident DJ"))}</h2>
    <p>${esc(t("We'd love to have you in our Resident Team: your own shows every month, your own page on our website, promotion on our Instagram and everything else you see in the tabs below."))}</p>
    <p class="mute small">${esc(t("Choose your residency and join with the email address of this login ({email}). Your Mission Control then becomes your resident Mission Control by itself.", { email: EMAIL }))}</p>
    <div class="actions"><button type="button" class="btn" data-pvtiers>${esc(t("Become a Resident"))}</button>
    <button type="button" class="btn ghost" data-peek>${esc(t("Take a look inside"))}</button></div>`;
}

// shows of this guest for the push tab: the booked hour from the booking key, or the air date the calendar sync found
function shows() {
  const l = [];
  if (BOOKED) { const [date, hour] = BOOKED.split("_"); l.push({ date, hour: +hour }); }
  if (GDOC?.airDate && GDOC.airTime) {
    const hour = +String(GDOC.airTime).slice(0, 2);
    if (!l.some(x => x.date === GDOC.airDate && x.hour === hour)) l.push({ date: GDOC.airDate, hour });
  }
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
  return l.filter(x => x.date >= today);
}

// status of the submission(s) of a DJ without an accepted mix
const ACCEPTED = ["approved", "booked", "done", "expired", "resident"];
let SUBS = null, NOTE = null, TAB = null;
export function applicant(on) {
  $("#portal").classList.toggle("applicant", on);
  $("#gbSub").classList.toggle("hidden", !on); $("#gbCard").classList.toggle("hidden", on);
  const note = $("#guestNote"), tab = document.querySelector('.tabs [data-tab="book"]');
  if (NOTE === null) { NOTE = note.textContent; TAB = tab.textContent; }
  note.textContent = on ? gt("This is your own area at Ibiza Stardust Radio. Here you see where your submission stands. The other areas show what our Resident DJs can do.") : NOTE;
  tab.textContent = on ? gt("Your submission") : TAB;
  if (on && document.querySelector('.tabs [data-tab="push"]').getAttribute("aria-selected") === "true") tab.click();
}
const subDate = x => x.t?.toDate ? x.t.toDate().toLocaleDateString(LOC, { day: "numeric", month: "long", year: "numeric" }) : "";
const subState = x => x.status === "declined" ? ["Not accepted", ""] : ["In review", "new"];
const pill = x => { const [s, c] = subState(x); return `<span class="pill ${c}">${esc(gt(s))}</span>`; };
function drawSub() {
  const l = [...(SUBS || [])];
  if (GDOC?.t && !l.some(x => x.id === GID)) l.push({ id: GID, ...GDOC });
  l.sort((a, b) => (b.t?.seconds || Infinity) - (a.t?.seconds || Infinity));
  const x = l[0], box = $("#gbSub");
  const again = `<div class="actions"><a class="btn" href="../guest/">${esc(gt("Send another mix"))}</a></div>`;
  if (!x) { box.innerHTML = `<h2>${esc(gt("Your submission"))}</h2>${again}`; return; }
  // South Africa: never a hint to try again (Dragan 17.12.2026, far too many submissions from there)
  const retry = x.country !== "South Africa";
  const text = x.status === "new" && x.audioState === "bad" ? `<p class="msg err">${esc(gt(DAMAGED, { min: x.audioMin || 0 }))}</p>${again}` : x.status === "declined"
    ? `<p>${esc(gt("Thank you so much for sending us your mix. This time it isn't the right fit for our program, so we can't offer you a guest show."))}</p>${retry ? `<p>${esc(gt("Feel free to try again with another mix."))}</p>${again}` : ""}`
    : `<p>${esc(gt(x.fastTrack ? "Your mix is with us and our team is reviewing it. You find our decision here within 3 days."
      : "Your mix is with us and our team is reviewing it. This can take up to 4 weeks. You find our decision here, so check back from time to time."))} ${esc(gt("If your mix is accepted, we also send you an email."))}</p>`;
  box.innerHTML = `<h2>${esc(gt("Your submission"))}</h2>
    <h3 dir="auto">${esc(x.title)} ${pill(x)}</h3><p class="mute small">${esc(subDate(x))}</p>${text}
    ${l.length > 1 ? `<h3 style="margin-top:22px">${esc(gt("Earlier submissions"))}</h3><ul class="list">${l.slice(1).map(y => `<li><span dir="auto">${esc(y.title)}</span> ${pill(y)}<div class="mute small">${esc(subDate(y))}</div></li>`).join("")}</ul>` : ""}`;
}

export function startGuest({ me, acc, unsub, onShows, reload, askPush }) {
  KEY = ""; GDOC = null; BOOKED = null; CUR = null; SUBS = null; applicant(false); EMAIL = me?.email || acc.email || "";
  shopTabs();
  const root = $("#gbPanel");
  const els = { root, msg: $("#gbMsg"), pick: $("#gbPick"), days: $("#gbDays"), done: $("#gbDone"), when: $("#gbWhen"), title: $("#gbTitle") };
  $("#gbDoneH").textContent = gt("You're booked ✨"); $("#gbDoneP").textContent = gt("Your mix is already with us, there's nothing else to upload.");
  $("#gbIntro").textContent = gt("All times are Ibiza time (Central European Time). Each show is one hour. You can book once with this link.");
  const tell = () => { onShows?.(shows()); promo(); };
  fsM.getDoc(fsM.doc(db, "config", "guestMail")).then(d => { CFG = d.exists() ? d.data() : {}; donate(); }).catch(() => { CFG = {}; donate(); });

  const mount = key => {
    if (!key || key === KEY) return;
    KEY = key; BOOKED = null;
    els.pick.classList.add("hidden"); els.done.classList.add("hidden");
    mountBooking(els, key, {
      onLoad: b => {
        CUR = b; BOOKED = b.status === "booked" ? b.slot : null; donate(); tell();
        // a booked slot is fixed: no "Book your slot" heading, guests read it as "pick a slot" (NOZI, 20.12.2026)
        if (BOOKED) els.title.textContent = t("Your booked slots");
      },
      onBooked: slot => { BOOKED = slot; CUR = { ...CUR, status: "booked" }; els.title.textContent = t("Your booked slots"); donate(); tell(); },
      beforeBook: ask, beforeDone: askPush,
    });
  };
  const isAccepted = () => !!(acc.bookKey || GDOC.bookKey || GDOC.supporterKey || ACCEPTED.includes(GDOC.status));
  // no accepted mix yet: status card; all mixes of this login, live (the one that gets accepted may be a later one)
  let watching = false, moving = false;
  const waitForYes = () => {
    applicant(true); drawSub();
    if (watching) return; watching = true;
    unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "guests"), fsM.where("uid", "==", me.uid)), s => {
      SUBS = s.docs.map(d => ({ id: d.id, ...d.data() }));
      if (isAccepted()) return;
      const yes = SUBS.find(x => x.id !== acc.gid && ACCEPTED.includes(x.status));
      if (yes && !moving) { moving = true; fsM.updateDoc(fsM.doc(db, "access", me.uid), { gid: yes.id, name: yes.name }).then(() => reload?.()).catch(e => console.error(e)); return; }
      drawSub();
    }, e => console.warn("submissions", e)));
  };
  // the guest's own submission: keys and air date, live (a donation switches to the Supporter key by itself)
  if (acc.gid) unsub.push(fsM.onSnapshot(fsM.doc(db, "guests", acc.gid), d => {
    GDOC = d.exists() ? d.data() : {}; invite();
    if (!isAccepted()) return waitForYes();
    applicant(false);
    mount(GDOC.supporterKey || GDOC.bookKey || acc.bookKey); tell(); promo();
  }, () => mount(acc.bookKey)));
  else mount(acc.bookKey);
  // what the guest sent for the Instagram post of the show (guestPromo/{gid}, see promo())
  PROMO = null; PROMO_DRAWN = ""; UID = me?.uid || ""; GID = acc.gid || "";
  if (acc.gid) unsub.push(fsM.onSnapshot(fsM.doc(db, "guestPromo", acc.gid), d => { PROMO = d.exists() ? d.data() : {}; promo(); }, () => { PROMO = {}; promo(); }));
}

let CUR = null;
const donateLink = () => (CFG && CFG.donateLink) || GUEST_MAIL.donateLink || "";
const isGuestOpen = () => CUR && CUR.kind === "guest" && CUR.status !== "booked";

// the donation card above the calendar, only while the free guest slot is still open
function donate() {
  const box = $("#gbDonate"); if (!box) return;
  const link = donateLink();
  box.classList.toggle("hidden", !isGuestOpen());
  box.innerHTML = `<h2>${esc(t("Get a better slot with a donation"))}</h2>
    <p>${esc(t("Guest slots are on Monday and Tuesday mornings. With a donation to Ibiza Stardust Radio you can choose a Supporter Prime-Time slot instead: weekend and evening slots, and your show is announced exclusively on our Instagram page."))}</p>
    <p class="mute small">${esc(t("Please donate with the email of this login. Once your donation has arrived, this calendar switches to the Supporter slots by itself (PayPal can take a few hours)."))}</p>
    ${link ? `<div class="actions"><a class="btn" href="${esc(link)}" target="_blank" rel="noopener">${esc(t("Donate with PayPal"))}</a></div>` : ""}`;
}

// before the free guest slot is booked: point out the donation once more, then book or not
function ask(slot, when) {
  if (!isGuestOpen()) return Promise.resolve(confirm(gt("Book {when} (Ibiza time)? You can book only once.", { when })));
  const box = $("#gbAsk"), link = donateLink();
  return new Promise(ok => {
    box.innerHTML = `<h3>${esc(t("Book {when} (Ibiza time)?", { when }))}</h3>
      <p>${esc(t("You can book your guest slot only once. Before you do: with a donation you get a much better Supporter Prime-Time slot instead."))}</p>
      <div class="actions">${link ? `<a class="btn ghost" href="${esc(link)}" target="_blank" rel="noopener" data-ask="donate">${esc(t("Donate first"))}</a>` : ""}
      <button type="button" class="btn" data-ask="yes">${esc(t("Book my guest slot"))}</button>
      <button type="button" class="linkbtn" data-ask="no">${esc(t("Close"))}</button></div>`;
    box.classList.remove("hidden"); box.scrollIntoView({ behavior: "smooth", block: "center" });
    box.onclick = e => {
      const a = e.target.closest("[data-ask]")?.dataset.ask; if (!a) return;
      box.classList.add("hidden"); box.onclick = null;
      ok(a === "yes");
    };
  });
}

// Instagram post of a booked guest show (Dragan 20.12.2026): the old Google Form "Guest Promotion" is closed, so the guest
// sends caption and portrait here, once the show has a date. scripts/archive_drive.py (guest_promotion) turns it into a row
// of the sheet "1. Guest Promotion", in the form's columns, and the poster run works from there as always (posted 3 days
// before the show). The caption goes over exactly as typed (same limits as /guest: 2,200 characters, 20 artists, 5 hashtags).
// Once the row is in the sheet (sheetRow), the guest only sees that we have it.
let PROMO = null, UID = "", GID = "", PROMO_DRAWN = "";
const countTags = s => ({ at: (s.match(/(^|\s)@[\w.]+/g) || []).length, hash: (s.match(/(^|\s)#[^\s#]+/g) || []).length });
const WHY = {
  small: "\"{name}\" is too small. Please upload a bigger photo (at least 1000 pixels wide).",
  noface: "\"{name}\": we can't see a face. Please upload a portrait where your face is clearly visible (no logo, artwork or photo from behind).",
  cut: "\"{name}\": your head is cut off at the top. Please upload a photo with your whole head and some space above it.",
  blurry: "\"{name}\" is blurry. Please upload a sharp photo."
};

function promo() {
  const box = $("#gbPromo"); if (!box || !GID || PROMO === null || GDOC === null) return;
  const show = shows()[0];
  const done = !!PROMO.status; // sent (it reaches the sheet with the next sync, within 5 minutes)
  const state = !show ? "none" : done ? "done" : "form";
  box.classList.toggle("hidden", state === "none");
  // "nothing else to upload" would contradict the open Instagram card right below it
  const doneP = $("#gbDoneP"); if (doneP) doneP.hidden = state === "form";
  if (state === PROMO_DRAWN && state !== "done") return; // never wipe what the guest is typing
  PROMO_DRAWN = state;
  if (state === "none") { box.innerHTML = ""; return; }
  if (state === "done") {
    box.innerHTML = `<h2>${esc(t("Your Instagram post"))}</h2><p>${esc(t("Thank you! We have your caption and portrait. Your poster goes out on our Instagram 3 days before your show. Need a change? Message us on Instagram."))}</p>
      ${PROMO.caption ? `<p class="mute small" style="white-space:pre-wrap">${esc(PROMO.caption)}</p>` : ""}`;
    return;
  }
  const sub = !!(GDOC.photoPath || GDOC.photoLink); // imported guests of the old form only have the Drive link
  box.innerHTML = `<h2>${esc(t("Your Instagram post"))}</h2>
    <p class="mute small">${esc(t("We post your poster with your caption on @ibizastardustradio 3 days before your show, at your show time. Send us your caption and a portrait photo here."))}</p>
    <label for="gpCap">${esc(t("Instagram caption"))}</label>
    <p class="mute small hint">${esc(t("Write something personal about the mix and say hi to your fans. Tag up to 20 artists whose music you play: when they find out their track is in your set, they often tune in and comment on Instagram, which is great for the algorithm, and sometimes they follow you back. Use up to 5 hashtags."))}</p>
    <textarea id="gpCap" maxlength="2200" rows="7"></textarea>
    <p class="mute small" id="gpCount"></p>
    <label for="gpPhoto">${esc(t("Your portrait photo for the Instagram promo"))}</label>
    <p class="mute small hint">${esc(t("A photo of you, not a cover or artwork. Ideally a sharp, high-resolution portrait or a photo of you at the decks, with your face clearly visible."))}</p>
    ${sub ? `<label class="aired"><input type="checkbox" id="gpSub" checked> ${esc(t("Use the portrait from my mix submission"))}</label>` : ""}
    <input id="gpPhoto" type="file" accept="image/*,.heic"${sub ? ' class="hidden"' : ""}>
    <progress id="gpBar" max="1" hidden></progress>
    <div class="actions"><button type="button" class="btn" id="gpBtn">${esc(t("Send"))}</button></div>
    <p class="msg" id="gpMsg"></p>`;
  const cap = $("#gpCap");
  cap.value = PROMO.caption || GDOC.caption || ""; // the guest's own words from the mix submission, as typed
  const count = () => {
    const c = countTags(cap.value), n = cap.value.length;
    $("#gpCount").innerHTML = `${esc(t("Characters"))}: <b class="${n > 2200 ? "warn" : ""}">${n} / 2200</b> · ${esc(t("Artists tagged"))}: <b class="${c.at > 20 ? "warn" : ""}">${c.at} / 20</b> · ${esc(t("Hashtags"))}: <b class="${c.hash > 5 ? "warn" : ""}">${c.hash} / 5</b>`;
    return { ...c, n };
  };
  cap.addEventListener("input", count); count();
  $("#gpSub")?.addEventListener("change", e => $("#gpPhoto").classList.toggle("hidden", e.target.checked));
  $("#gpPhoto").addEventListener("change", e => pickPhoto(e.target, t, "This file can't be used as a photo. Please choose a JPG or PNG."));
  $("#gpBtn").addEventListener("click", () => sendPromo(count));
}

async function sendPromo(count) {
  const msg = $("#gpMsg"), btn = $("#gpBtn"), say = (s, k, v) => setMsg(msg, t(s, v), k);
  const caption = $("#gpCap").value.trim(), c = count();
  if (!caption) return say("Please add your Instagram caption, so we can promote your show.", "err");
  if (c.at > 20) return say("Please tag at most 20 artists in your caption.", "err");
  if (c.hash > 5) return say("Please use at most 5 hashtags in your caption.", "err");
  const useSub = !!$("#gpSub")?.checked && !!(GDOC.photoPath || GDOC.photoLink); let f = $("#gpPhoto").files[0];
  if (!useSub && !f) return say("Please add a portrait photo for your Instagram promo.", "err");
  btn.disabled = true;
  try {
    const doc = { uid: UID, caption, status: "new", t: fsM.serverTimestamp() };
    if (useSub) doc.useSubmission = true;
    else {
      if (!/^image\//.test(typeOf(f))) { btn.disabled = false; return say('"{name}" is not a photo. Please choose a JPG, PNG or HEIC photo.', "err", { name: f.name }); }
      say("Checking \"{name}\"…", "", { name: f.name });
      try { f = await toJpeg(f); } catch (e) { btn.disabled = false; return say("This file can't be used as a photo. Please choose a JPG or PNG.", "err"); }
      const { checkPhoto } = await import("../portal/photocheck.js?v=2");
      const ck = await checkPhoto(f).catch(() => ({ ok: true }));
      if (!ck.ok) { btn.disabled = false; return say(WHY[ck.reason] || WHY.noface, "err", { name: f.name }); }
      const pic = await shrink(f, 2400), name = pic === f ? f.name : f.name.replace(/\.[^.]+$/, "") + ".jpg";
      say("Uploading your photo… {p}%", "", { p: 0 });
      doc.photoPath = await upload(`guests/${UID}/promo-${Date.now()}-${safeName(name)}`, pic, $("#gpBar"), pic === f ? typeOf(f) : "image/jpeg",
        p => say("Uploading your photo… {p}%", "", { p: Math.round(p * 100) }));
      doc.photoName = name;
    }
    await fsM.setDoc(fsM.doc(db, "guestPromo", GID), doc);
    PROMO = { ...doc }; promo();
  } catch (e) { btn.disabled = false; setMsg(msg, niceError(e), "err"); }
}
