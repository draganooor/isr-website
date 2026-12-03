// Emails for residents' rotation tracks (tab "Your Tracks"), same look as the guest emails (portal/guest-mail.js).
// "accept": ISR taps "Annehmen" on the admin page. "play": the calendar sync saw the track on air (scripts/track_plays.py).
// ISR edits the texts on the admin page (config/trackMail); these are the defaults. {name} = DJ name, {title} = track name,
// {plays} = how often it has played so far. [listen-button] on its own line puts the "listen live" button there.
import { render } from "./guest-mail.js";

export const TRACK_MAIL = {
  acceptSubject: "{name}, your track is in our daily rotation 🎶",
  acceptText: `Hi {name}!

Great news: your track "{title}" was accepted by our review team and goes into the daily rotation of Ibiza Stardust Radio.

From now on you'll get an email every time it plays, so you can share the moment with your fans.

Your track stays in rotation for as long as you are a resident on Ibiza Stardust Radio.

Big love,
Ibiza Stardust Radio`,
  playSubject: "🔴 Your track \"{title}\" is on air right now",
  playText: `Hi {name}!

Your track "{title}" is playing right now on Ibiza Stardust Radio. Tune in and share it with your fans!

[listen-button]

Big love,
Ibiza Stardust Radio`,
  listenLink: "https://linktr.ee/ibizastardustradio",
  listenLabel: "Listen live",
};

const fill = (s, v) => String(s || "").replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m);
const merged = cfg => ({ ...TRACK_MAIL, ...Object.fromEntries(Object.entries(cfg || {}).filter(([, x]) => x !== "" && x != null)) });
const FOOTER = "You got this email because you are a Resident DJ on Ibiza Stardust Radio.";

export function trackAcceptMail(cfg, { name, title, site, cover }) {
  const c = merged(cfg), v = { name, title };
  return render(fill(c.acceptSubject, v), fill(c.acceptText, v), site, {}, "Daily rotation", "Your track is in rotation", { image: cover, footer: FOOTER });
}

export function trackPlayMail(cfg, { name, title, site, cover, plays }) {
  const c = merged(cfg), v = { name, title, plays: String(plays || 1) };
  return render(fill(c.playSubject, v), fill(c.playText, v), site, { listen: [c.listenLink, c.listenLabel, true] }, "On air", "Your track is on air", { image: cover, footer: FOOTER });
}
