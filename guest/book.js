// Booking page for accepted guest DJs and supporters (link with a personal key from the acceptance / supporter mail).
// The booking itself lives in guest/booking.js (shared with the guest version of Mission Control).
import { t, translatePage, languageMenu } from "./i18n.js?v=3";
import { mountBooking } from "./booking.js?v=2";

// the page in the visitor's language (guest/i18n.js); names and mix titles of the DJ stay as they are
translatePage(); languageMenu(null, document.querySelector("header"));
const $ = s => document.querySelector(s);
mountBooking({ root: document, msg: $("#bMsg"), pick: $("#bPick"), days: $("#bDays"), done: $("#bDone"), when: $("#bWhen"), title: $("#bTitle"), kind: $("#bKind") },
  new URLSearchParams(location.search).get("k") || "", { anon: true });

// guest DJs have their own Mission Control now (resident/guest.js, Dragan 15.12.2026): booking and push messages, with the same key
const key = (new URLSearchParams(location.search).get("k") || "").replace(/[^\w-]/g, "");
if (key) {
  const p = document.createElement("div"); p.className = "card";
  p.innerHTML = `<p></p><div class="actions"><a class="btn ghost"></a></div>`;
  p.querySelector("p").textContent = t("New: your own Mission Control. Book your slot and promote your show with a push message in our app.");
  const a = p.querySelector("a"); a.textContent = t("Open Mission Control"); a.href = "https://ibizastardustradio.com/resident/?guest=" + key;
  document.querySelector("main").append(p);
}
