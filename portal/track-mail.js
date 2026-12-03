// Emails for residents' rotation tracks (tab "Your Tracks"), same look as the guest emails (portal/guest-mail.js).
// "accept": ISR taps "Annehmen" on the admin page. "soon": about 90 minutes before the track plays, at most once a week per DJ
// (the calendar sync reads Radio King's queue, scripts/track_plays.py).
// ISR edits the texts on the admin page (config/trackMail); these are the defaults. {name} = DJ name, {title} = track name,
// {time} = when it plays (Ibiza time), {plays} = how often it has played so far. [listen-button] on its own line puts the "listen live" button there.
import { render } from "./guest-mail.js";

export const TRACK_MAIL = {
  acceptSubject: "{name}, your track is in our daily rotation 🎶",
  acceptText: `Hi {name}!

Great news: your track "{title}" was accepted by our review team and goes into the daily rotation of Ibiza Stardust Radio.

Once a week at most, we'll email you about 90 minutes before it plays, so you can tell your fans to tune in.

Your track stays in rotation for as long as you are a resident on Ibiza Stardust Radio.

Big love,
Ibiza Stardust Radio`,
  soonSubject: "🔴 Your track \"{title}\" plays at {time} (Ibiza time)",
  soonText: `Hi {name}!

Your track "{title}" plays on Ibiza Stardust Radio at about {time} (Ibiza time), in around 90 minutes.

Tune in, tell your fans and share the moment with them!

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

export function trackSoonMail(cfg, { name, title, site, cover, time, plays }) {
  const c = merged(cfg), v = { name, title, time: time || "", plays: String(plays || 0) };
  return render(fill(c.soonSubject, v), fill(c.soonText, v), site, { listen: [c.listenLink, c.listenLabel, true] }, "Coming up", "Your track plays soon", { image: cover, footer: FOOTER });
}
