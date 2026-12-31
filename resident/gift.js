// Tab "Shop voucher" (Dragan 27.12.2026): the resident's personal link for family and friends, who buy a shop voucher with
// card or PayPal (gift/), and the credit that is left. scripts/gifts.py checks the payment and adds the amount to wallet/{uid},
// the same credit as the Fast-Track reward: mini shop, push credits, show archive. Vouchers from the prize wheel are apart.
// A surprise comes as a card with a code, which the DJ enters here.
// Open for everyone since 29.12.2026 (OPEN in scripts/gifts.py). Until the ISR Shop takes orders (public/giftShop.shop) the credit pays for
// push messages and the show archive, and the texts say that the shop opens soon.
import { db, fsM, $, esc } from "../portal/fb.js";
import { t, LOC } from "./i18n.js?v=92";
import { t as g } from "../gift/i18n.js?v=3";
import { code } from "./referral.js?v=35";

const eur = x => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(+x || 0);
const day = x => x ? new Date(x.seconds * 1000).toLocaleDateString(LOC, { timeZone: "Europe/Madrid", day: "numeric", month: "long", year: "numeric" }) : "";
const tab = () => document.querySelector('[data-tab="gift"]');
let started = false, ME = null, LINK = "", GIFTS = [], AVAIL = 0, REDEEM = null, SHOP = false;

// onShow: the row of tabs changed
export async function startGift(me, acc, unsub, onShow) {
  if (started || ["guest", "preview"].includes(acc.role)) return;
  started = true; ME = me;
  const shop = await fsM.getDoc(fsM.doc(db, "public", "giftShop")).then(d => d.data(), () => null);
  if (!started || ME !== me || !shop || !(shop.open || acc.test)) return;
  SHOP = !!shop.shop;
  unsub.push(fsM.onSnapshot(fsM.doc(db, "wallet", me.uid), d => { AVAIL = d.exists() ? +d.data().available || 0 : 0; draw(); }, () => {}));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "gifts"), fsM.where("uid", "==", me.uid)), s => {
    GIFTS = s.docs.map(d => d.data()).filter(x => x.status === "paid").sort((a, b) => (b.paidAt?.seconds || 0) - (a.paidAt?.seconds || 0)); draw();
  }, () => {}));
  tab().textContent = g("Shop voucher"); tab().classList.remove("hidden"); draw(); onShow();
}

// the link is made the first time the tab is opened (the same code as the Fast-Track link)
export async function openGift() {
  if (!started || LINK) return;
  const me = ME;
  try { const c = await code(); if (ME === me) { LINK = new URL("../gift/?to=" + c, location.href).href; draw(); } }
  catch (e) { console.error(e); const m = $("#giftMsg"); if (m) { m.textContent = t("Could not load right now. Please try again later."); m.className = "msg err"; } }
}

function draw() {
  const box = $("#giftBox"); if (!box || !started) return;
  const typed = $("#giftCode")?.value || "", focus = document.activeElement?.id === "giftCode"; // a redraw keeps what the DJ is typing
  box.innerHTML = `<div class="card"><h2>${esc(g("Shop voucher"))}</h2>
      <p style="font-size:18px;margin:0 0 6px"><b>${esc(t("Available: {amount}", { amount: eur(AVAIL) }))}</b></p>
      <p>${esc(g("Would your family or friends like to give you something? Send them your personal link. They choose an amount, pay by card or with PayPal, and you get the shop voucher."))}</p>
      <p class="mute small">${SHOP ? "" : esc(g("Our new shop opens soon.")) + " "}${esc(g("The voucher can also pay for other features, such as push messages or the show archive. Whatever isn't spent stays available."))}</p>
      <label for="giftLink">${esc(g("Your gift link"))}</label>
      <input id="giftLink" readonly value="${esc(LINK)}" placeholder="${esc(t("Loading…"))}" style="font-size:15px" dir="ltr">
      <div class="actions"><button type="button" class="btn" id="giftCopy"${LINK ? "" : " disabled"}>${t("Copy link")}</button>${navigator.share ? `<button type="button" class="btn ghost" id="giftShare"${LINK ? "" : " disabled"}>${t("Share")}</button>` : ""}</div>
      <p class="msg" id="giftMsg" role="status"></p></div>
    <form class="card" id="giftRedeem"><label for="giftCode" style="margin-top:0;font-size:17px">${esc(g("Do you have a gift card with a code?"))}</label>
      <input id="giftCode" placeholder="ISR-XXXX-XXXX-XXXX" maxlength="30" autocomplete="off" autocapitalize="characters" spellcheck="false" dir="ltr" value="${esc(typed)}">
      <p class="mute small" style="margin:10px 0 0">${SHOP ? "" : esc(g("Our new shop opens soon.")) + " "}${esc(g("The voucher can also pay for other features, such as push messages or the show archive. Whatever isn't spent stays available."))}</p>
      <div class="actions"><button class="btn">${esc(g("Redeem the code"))}</button></div><p class="msg" id="giftRMsg" role="status"></p></form>
    <div class="card"><h3>${esc(g("Gifts you received"))}</h3><ul class="list">${GIFTS.map(x =>
      `<li><b>${esc(eur(x.amount))}</b> · ${esc(x.from ? g("Gift from {name}", { name: x.from }) : g("Gift"))}<div class="mute small">${esc(day(x.paidAt))}</div></li>`).join("")
      || `<li class="mute">${esc(g("Nobody has sent you a gift yet."))}</li>`}</ul></div>`;
  if (focus) $("#giftCode").focus();
  const msg = (s, k) => { REDEEM = [s, k]; $("#giftRMsg").textContent = s; $("#giftRMsg").className = "msg " + k; };
  if (REDEEM) msg(...REDEEM);
  $("#giftRedeem").addEventListener("submit", async e => {
    e.preventDefault();
    const b = e.target.querySelector("button"), raw = $("#giftCode").value.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^ISR/, "");
    b.disabled = true;
    // the id of the gift is its code; only the resident it was bought for can take it, once (firestore.rules)
    try { if (raw.length !== 12) throw { code: "permission-denied" };
      await fsM.updateDoc(fsM.doc(db, "gifts", "ISR-" + raw.match(/.{4}/g).join("-")), { uid: ME.uid });
      if ($("#giftCode")) $("#giftCode").value = ""; msg(g("The voucher is yours! The amount appears in your credit within a few minutes."), "ok");
    } catch (err) { const no = ["permission-denied", "not-found"].includes(err.code); if (!no) console.error(err);
      msg(no ? g("This code isn't valid, or it has already been used.") : t("Could not load right now. Please try again later."), "err"); }
    $("#giftRedeem button").disabled = false;
  });
  $("#giftCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(LINK); } catch (e) { $("#giftLink").select(); document.execCommand?.("copy"); }
    $("#giftMsg").textContent = t("Link copied ✓"); $("#giftMsg").className = "msg ok";
  });
  $("#giftShare")?.addEventListener("click", () => navigator.share({ title: "Ibiza Stardust Radio", url: LINK }).catch(() => {}));
}

export function stopGift() { started = false; ME = null; LINK = ""; GIFTS = []; AVAIL = 0; REDEEM = null; tab()?.classList.add("hidden"); }
