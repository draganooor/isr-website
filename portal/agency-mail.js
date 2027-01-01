// Booking request from the agency page (agency/, Dragan 01.01.2027), mailed to the DJ by scripts/agency.py. Reply-to is the
// person who asked, so the DJ simply answers this email. What that person typed is never translated.
import { render } from "./guest-mail.js?v=6";

const one = s => String(s || "").replace(/\s+/g, " ").trim();
export function agencyRequestMail({ name, from, email, date, place, type, offer, message, site, lang = "en", other }) {
  const fields = [["Date", date], ["Venue", place], ["Event", type], ["Offer", offer], ["Name", from], ["Email", email]].filter(([, v]) => one(v));
  return render("New booking request from {from}", `Hi {name},

you have a new booking request from your agency page.

${fields.map(([k]) => `${k}:\n{v${k}}`).join("\n\n")}

${one(message) ? "Message:\n{message}\n\n" : ""}Simply reply to this email: your answer goes straight to {from}. Ibiza Stardust Radio is not part of the booking.`, site, {}, "Agency", "New booking request",
  { theme: "gold", lang, other, vars: { name, from: one(from), message: String(message || "").trim(), ...Object.fromEntries(fields.map(([k, v]) => ["v" + k, one(v)])) },
    footer: "You got this email because someone filled in the form on your agency page." });
}
