// Guest version of Mission Control (Dragan 15.12.2026). Accepted guest DJs get their own login (access/{uid}.role "guest",
// made with the personal key from their acceptance mail, resident/app.js). They see the whole Mission Control, but only two
// tabs work: "Book Your Slot" (their one guest slot, or the Supporter slot after a donation), "Push Message" (one-time PayPal payment per push, no credits) and "ISR Shop".
// Every other tab carries an "Only for Residents" stamp and shows what Resident DJs can do there. Residency is by invitation:
// we show it, we don't offer it. Once ISR has invited the guest (guests/{gid}.residentInviteAt, the invitation mail from
// scripts/resident_invites.py), a card above the tabs and every locked tab offer "Become a Resident" (Dragan 16.12.2026):
// it opens our page /join/ with the residencies; joining with the email of this login turns it into a resident login
// (scripts/patreon_logins.py). Guest slots stay strictly apart from resident slots (guestBook keys, firestore.rules).
// Booking: guests/{gid} (readable by this login) holds bookKey (guest slot) and, after a donation, supporterKey: the
// Supporter key always wins, so the calendar switches by itself once paypal_donations.py (or ISR on the admin page) has
// matched the donation. Before a guest books the free guest slot, we point out the donation once more (Dragan 15.12.2026);
// the donation tiers are never named.
import { db, fsM, $, esc } from "../portal/fb.js";
import { t } from "./i18n.js?v=23";
import { t as gt } from "../guest/i18n.js?v=4";
import { mountBooking } from "../guest/booking.js?v=1";
import { GUEST_MAIL } from "../portal/guest-mail.js";

// what Resident DJs get on each tab a guest can't use
export const LOCKED = {
  shows: ["Your Shows", "Upload a new show for every slot, with your own Instagram caption, and choose when your promo goes out on @ibizastardustradio."],
  chat: ["Your Chat", "Read everything your listeners wrote in the live chat during your shows."],
  community: ["Community Chat", "Chat with all Resident DJs of Ibiza Stardust Radio, find partners for collabs and get our news first."],
  page: ["Your Page", "Your own page on our website, with bio, photos, links and a follow button: your fans get a push message when you go live."],
  tracks: ["Your Tracks", "Send your own productions for our daily rotation and see how often they were played."],
  mixcloud: ["Mixcloud", "Get your shows published on the Mixcloud channel of Ibiza Stardust Radio."],
  soundcloud: ["SoundCloud", "Get your shows uploaded and reposted on the SoundCloud channel of Ibiza Stardust Radio."],
  archive: ["Your Show Archive", "All your past shows in a player on your resident page, for your fans to listen again."],
};
export const STAMP = () => t("Only for Residents");

export function lockedPanel(tab) {
  const [name, what] = LOCKED[tab] || ["", ""];
  return `<div class="stampwrap"><h2>${esc(t(name))}</h2><p>${esc(t(what))}</p><span class="stamp" aria-hidden="true">${esc(STAMP())}</span></div>
    <p class="mute small">${esc(t("This area is for the Resident DJs of Ibiza Stardust Radio. Residency is by invitation only."))}</p>
    ${invited() ? `<div class="actions"><a class="btn" href="${JOIN}">${esc(t("Become a Resident"))}</a></div>` : ""}`;
}

let KEY = "", GDOC = null, CFG = null, BOOKED = null, EMAIL = "";
const JOIN = "../join/#tiers";
const invited = () => !!GDOC?.residentInviteAt;

// the invitation card above the tabs, only after ISR invited this guest
function invite() {
  const box = $("#residentInvite"); if (!box) return;
  box.classList.toggle("hidden", !invited());
  if (!invited()) return;
  box.innerHTML = `<h2>${esc(t("You're invited to become a Resident DJ"))}</h2>
    <p>${esc(t("We'd love to have you in our Resident Team: your own shows every month, your own page on our website, promotion on our Instagram and everything else you see in the tabs below."))}</p>
    <p class="mute small">${esc(t("Choose your residency and join with the email address of this login ({email}). Your Mission Control then becomes your resident Mission Control by itself.", { email: EMAIL }))}</p>
    <div class="actions"><a class="btn" href="${JOIN}">${esc(t("Become a Resident"))}</a></div>`;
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

export function startGuest({ me, acc, unsub, onShows }) {
  KEY = ""; GDOC = null; BOOKED = null; EMAIL = me?.email || acc.email || "";
  const root = $("#gbPanel");
  const els = { root, msg: $("#gbMsg"), pick: $("#gbPick"), days: $("#gbDays"), done: $("#gbDone"), when: $("#gbWhen"), title: $("#gbTitle") };
  $("#gbDoneH").textContent = gt("You're booked ✨"); $("#gbDoneP").textContent = gt("Your mix is already with us, there's nothing else to upload.");
  $("#gbIntro").textContent = gt("All times are Ibiza time (Central European Time). Each show is one hour. You can book once with this link.");
  const tell = () => onShows?.(shows());
  fsM.getDoc(fsM.doc(db, "config", "guestMail")).then(d => { CFG = d.exists() ? d.data() : {}; donate(); }).catch(() => { CFG = {}; donate(); });

  const mount = key => {
    if (!key || key === KEY) return;
    KEY = key; BOOKED = null;
    els.pick.classList.add("hidden"); els.done.classList.add("hidden");
    mountBooking(els, key, {
      onLoad: b => { CUR = b; BOOKED = b.status === "booked" ? b.slot : null; donate(); tell(); },
      onBooked: slot => { BOOKED = slot; CUR = { ...CUR, status: "booked" }; donate(); tell(); },
      beforeBook: ask,
    });
  };
  // the guest's own submission: keys and air date, live (a donation switches to the Supporter key by itself)
  if (acc.gid) unsub.push(fsM.onSnapshot(fsM.doc(db, "guests", acc.gid), d => {
    GDOC = d.exists() ? d.data() : {}; invite();
    mount(GDOC.supporterKey || GDOC.bookKey || acc.bookKey); tell();
  }, () => mount(acc.bookKey)));
  else mount(acc.bookKey);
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
