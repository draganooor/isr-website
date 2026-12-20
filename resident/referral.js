// Tab "Invite a DJ" (Dragan 20.12.2026): the resident's personal Fast-Track link for DJ friends. A friend who sends a mix
// through it gets ISR's decision about a residency within 3 days. Thank-you: €25 credit, shown as soon as the friend is
// a resident, usable once the friend has paid the residency for the 3rd time (scripts/referrals.py).
// - refCodes/{code} {uid, slug, name}: the resident's code, made here once (firestore.rules)
// - referrals/{gid}: the invited friends and their status, wallet/{uid}: the credit (both written only by the server)
// - the credit pays push credits (resident/push.js, pushBuys wallet: true) and ISR Shop orders (walletShop/{id},
//   refunded by PayPal payout up to the credit left; card in the tab "ISR Shop")
import { db, fsM, $, esc } from "../portal/fb.js";
import { t, LOC } from "./i18n.js?v=55";

const LINK = code => new URL("../guest/?ref=" + code, location.href).href;
const eur = x => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR" }).format(+x || 0);
const newCode = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(9)))).replace(/\+/g, "-").replace(/\//g, "_");
const STATUS = {
  submitted: ["Mix sent · decision within 3 days", "new"],
  declined: ["Not accepted this time", "late"],
  accepted: ["Invited to become a resident", "new"],
  invited: ["Invited to become a resident", "new"],
  resident: ["Resident · payment {n} of 3", "new"],
  ended: ["Residency ended before the third payment", "late"],
  unlocked: ["€25 unlocked ✓", "done"],
  before: ["Was a resident before · no credit", "late"],
  self: ["Your own mix · no credit", "late"]
};

let started = false, CODE = "", REFS = [], SHOP = [], W = { earned: 0, pending: 0, spent: 0, available: 0 }, ME = null, ACC = null;

export function startReferral(me, acc, unsub) {
  if (started || acc.role === "guest" || acc.role === "preview") return;
  started = true; ME = me; ACC = acc;
  unsub.push(fsM.onSnapshot(fsM.doc(db, "wallet", me.uid), d => { W = { ...W, ...(d.exists() ? d.data() : {}) }; draw(); }, () => {}));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "referrals"), fsM.where("uid", "==", me.uid)), s => {
    REFS = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 0) - (a.t?.seconds || 0)); draw();
  }, () => {}));
  unsub.push(fsM.onSnapshot(fsM.query(fsM.collection(db, "walletShop"), fsM.where("uid", "==", me.uid)), s => {
    SHOP = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.t?.seconds || 0) - (a.t?.seconds || 0)); drawShop();
  }, () => {}));
  draw(); drawShop();
}

// the code is made the first time the tab is opened
async function code() {
  if (CODE) return CODE;
  const s = await fsM.getDocs(fsM.query(fsM.collection(db, "refCodes"), fsM.where("uid", "==", ME.uid), fsM.limit(1)));
  if (!s.empty) return (CODE = s.docs[0].id);
  const c = newCode();
  await fsM.setDoc(fsM.doc(db, "refCodes", c), { uid: ME.uid, slug: ACC.slug, name: ACC.name, t: fsM.serverTimestamp() });
  return (CODE = c);
}

export async function openReferral() {
  if (!started) return;
  draw();
  try { await code(); draw(); } catch (e) { console.error(e); }
}

function draw() {
  const box = $("#refBox"); if (!box || !started) return;
  const link = CODE ? LINK(CODE) : "";
  box.innerHTML = `<div class="card">
      <h2>${t("Invite a DJ friend")}</h2>
      <p>${t("Know a DJ who would fit Ibiza Stardust Radio? Send them your personal Fast-Track link. They send us a mix through it and get our decision about a residency within 3 days.")}</p>
      <p>${t("Your thank-you: €25 credit in your Mission Control as soon as your friend is a resident. You can use it once your friend has paid the residency for the third time.")}</p>
      <label for="refLink">${t("Your Fast-Track link")}</label>
      <input id="refLink" readonly value="${esc(link)}" placeholder="${esc(t("Loading…"))}" style="font-size:15px" dir="ltr">
      <div class="actions"><button type="button" class="btn" id="refCopy"${link ? "" : " disabled"}>${t("Copy link")}</button>${navigator.share ? `<button type="button" class="btn ghost" id="refShare"${link ? "" : " disabled"}>${t("Share")}</button>` : ""}</div>
      <p class="msg" id="refMsg"></p>
    </div>
    <div class="card">
      <h2>${t("Your credit")}</h2>
      <p style="font-size:18px;margin:0 0 6px"><b>${esc(t("Available: {amount}", { amount: eur(W.available) }))}</b></p>
      ${+W.pending ? `<p class="mute small">${esc(t("Waiting for your friends' payments: {amount}", { amount: eur(W.pending) }))}</p>` : ""}
      <p class="mute small">${t("Use your credit for push messages and for orders in the ISR Shop.")}</p>
    </div>
    <div class="card"><h2>${t("Your invited friends")}</h2><ul class="list">${REFS.map(r => {
      const [txt, cls] = STATUS[r.status] || STATUS.submitted;
      return `<li><b>${esc(r.friend || "")}</b> <span class="pill ${cls}">${esc(t(txt, { n: Math.min(3, +r.payments || 0) }))}</span></li>`;
    }).join("") || `<li class="mute">${t("Nobody has sent a mix with your link yet.")}</li>`}</ul></div>`;
  $("#refCopy")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(link); } catch (e) { $("#refLink").select(); document.execCommand?.("copy"); }
    $("#refMsg").textContent = t("Link copied ✓"); $("#refMsg").className = "msg ok";
  });
  $("#refShare")?.addEventListener("click", () => navigator.share({ title: "Ibiza Stardust Radio", url: link }).catch(() => {}));
}

// tab "ISR Shop": pay an order with the credit (only shown when there is credit or an order paid with it)
function drawShop() {
  const box = $("#shopCredit"); if (!box || !started) return;
  const avail = +W.available || 0;
  box.classList.toggle("hidden", !avail && !SHOP.length);
  if (!avail && !SHOP.length) return;
  const keep = box.querySelector("form") && document.activeElement && box.contains(document.activeElement);
  if (keep) return; // don't wipe what the DJ is typing
  box.innerHTML = `<h2>${t("Pay your ISR Shop order with your credit")}</h2>
    <p style="font-size:18px;margin:0 0 6px"><b>${esc(t("Available: {amount}", { amount: eur(avail) }))}</b></p>
    <p class="mute small">${t("Order in the shop as usual. Then enter your order number, the order total and your PayPal email: we send you the amount from your credit with PayPal.")}</p>
    ${avail ? `<form class="shipform" id="shopCreditForm">
      <label>${t("Order number")}</label><input name="order" maxlength="40" autocomplete="off">
      <label>${t("Order total in € (incl. shipping)")}</label><input name="total" inputmode="decimal" maxlength="10">
      <label>${t("Your PayPal email")}</label><input name="paypal" type="email" maxlength="120" autocomplete="email">
      <div class="actions"><button class="btn">${t("Pay with my credit")}</button></div><p class="msg"></p></form>` : ""}
    ${SHOP.length ? `<ul class="list">${SHOP.map(x => `<li><b>${esc(x.order)}</b> <span class="mute small">· ${esc(eur(x.total))}</span><div class="small mute">${esc(
      x.status === "done" ? t("Refunded: {amount} sent to your PayPal ({email}) ✓", { amount: eur(x.amount), email: x.paypal })
      : x.status === "nocredit" ? t("Not enough credit left.")
      : t("Thanks! We'll send {amount} to your PayPal ({email}) within a few hours.", { amount: eur(Math.min(+x.total || 0, +x.amount || avail || +x.total)), email: x.paypal }))}</div></li>`).join("")}</ul>` : ""}`;
  box.querySelector("form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, msg = f.querySelector(".msg"), v = n => f.elements[n].value.trim();
    const total = Math.round(parseFloat(v("total").replace(",", ".")) * 100) / 100;
    const doc = { uid: ME.uid, slug: ACC.slug, name: ACC.name, order: v("order").slice(0, 40), total, paypal: v("paypal").slice(0, 120), status: "new", t: fsM.serverTimestamp() };
    if (!doc.order || !(total > 0 && total < 10000) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(doc.paypal)) { msg.textContent = t("Please fill in all fields."); msg.className = "msg err"; return; }
    f.querySelector("button").disabled = true;
    try { await fsM.addDoc(fsM.collection(db, "walletShop"), doc); f.reset(); f.querySelector("button").disabled = false; document.activeElement?.blur(); drawShop(); }
    catch (err) { f.querySelector("button").disabled = false; msg.textContent = t("Could not load right now. Please try again later."); msg.className = "msg err"; }
  });
}

export function stopReferral() { started = false; CODE = ""; REFS = []; SHOP = []; W = { earned: 0, pending: 0, spent: 0, available: 0 }; }
