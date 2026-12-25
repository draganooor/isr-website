// Emails for residents' rotation tracks (tab "Your Tracks"), in the gold look of all Resident DJ emails (render in portal/guest-mail.js).
// "accept": ISR taps "Annehmen" on the admin page. Plays get no email: they are listed under the track in "Your Tracks".
// ISR edits the texts on the admin page (config/trackMail); these are the defaults. {name} = DJ name, {title} = track name.
import { render } from "./guest-mail.js?v=2";

export const TRACK_MAIL = {
  acceptSubject: "{name}, your track is in our daily rotation 🎶",
  acceptText: `Hi {name}!

Great news: your track "{title}" was accepted by our review team and goes into the daily rotation of Ibiza Stardust Radio.

In Mission Control under "Your Tracks" you can see the date and time of every play.

Your track stays in rotation for as long as you are a resident on Ibiza Stardust Radio.

Big love,
Ibiza Stardust Radio`,
};

const merged = cfg => ({ ...TRACK_MAIL, ...Object.fromEntries(Object.entries(cfg || {}).filter(([, x]) => x !== "" && x != null)) });
const FOOTER = "You got this email because you are a Resident DJ of Ibiza Stardust Radio.";

export function trackAcceptMail(cfg, { name, title, site, cover, lang, other }) {
  const c = merged(cfg);
  return render(c.acceptSubject, c.acceptText, site, {}, "Daily rotation", "Your track is in rotation", { image: cover, footer: FOOTER, theme: "gold", vars: { name, title }, lang, other });
}
