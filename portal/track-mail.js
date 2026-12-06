// Emails for residents' rotation tracks (tab "Your Tracks"), in the gold look of all Resident DJ emails (render in portal/guest-mail.js).
// "accept": ISR taps "Annehmen" on the admin page. Plays get no email: they are listed under the track in "Your Tracks".
// ISR edits the texts on the admin page (config/trackMail); these are the defaults. {name} = DJ name, {title} = track name.
import { render } from "./guest-mail.js";

export const TRACK_MAIL = {
  acceptSubject: "{name}, your track is in our daily rotation 🎶",
  acceptText: `Hi {name}!

Great news: your track "{title}" was accepted by our review team and goes into the daily rotation of Ibiza Stardust Radio.

In your resident area under "Your Tracks" you can see the date and time of every play.

Your track stays in rotation for as long as you are a resident on Ibiza Stardust Radio.

Big love,
Ibiza Stardust Radio`,
};

const fill = (s, v) => String(s || "").replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m);
const merged = cfg => ({ ...TRACK_MAIL, ...Object.fromEntries(Object.entries(cfg || {}).filter(([, x]) => x !== "" && x != null)) });
const FOOTER = "You got this email because you are a Resident DJ on Ibiza Stardust Radio.";

export function trackAcceptMail(cfg, { name, title, site, cover }) {
  const c = merged(cfg), v = { name, title };
  return render(fill(c.acceptSubject, v), fill(c.acceptText, v), site, {}, "Daily rotation", "Your track is in rotation", { image: cover, footer: FOOTER, theme: "gold" });
}
