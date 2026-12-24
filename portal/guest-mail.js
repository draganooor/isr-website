// "Your mix is accepted" email for guest DJs (sent by the "Trigger Email" Firebase extension from the `mail` collection).
// ISR edits subject, text and links on the admin page (config/guestMail); these are the defaults.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// In the texts: a paragraph "## Heading" becomes a heading, [guest-button] / [donate-button] on their own line put the
// booking / donation button exactly there (otherwise they go at the end), and web addresses become links.
export const GUEST_MAIL = {
  subject: "{name}, your mix is going out to the world ✨ Ibiza Stardust Radio",
  text: `Hi {name}!

We are happy to inform you that your set "{title}" was accepted by our review team. We have decided that it meets all our artistic and technical requirements.

## Book your guest slot

Book your free guest slot with the button below. Guest slots are limited, so the next free dates are usually a few months ahead. Please book with this email address, so we can match your booking to your set.

[guest-button]

## Supporter Prime-Time slots

You can get a Supporter Prime-Time slot (weekend slots and Prime-Time evening slots) by making a donation for our project.

Ibiza Stardust Radio is a 100% commercial-free radio station. We are a group of DJs and producers who do this work without being paid for it. We need the donations to cover our operating costs.

Our mission is to give as many DJs as possible the chance to show their talent to the world!

Every SUPPORTER receives a special SUPPORTER LINK upon their donation to choose a Prime-Time slot for their show.

As a SUPPORTER you will be able to book a Prime-Time broadcasting slot in the next weeks, and your upcoming show is going to be exclusively announced on our Instagram page for our 70,000 followers!

Please use the PayPal link below to make a donation and support our project!

[donate-button]

## Residency on Ibiza Stardust Radio

We will be sending out Resident DJ invitations in the next few days to those DJs who we think would fit well in our team. Check your email inbox and spam regularly!

## Broadcasting links

This Linktree contains the list of our 24/7 audio and video streams, with 200,000 listeners from 220 countries every month. Share it with your fans!

https://linktr.ee/ibizastardustradio`,
  guestLink: "",
  guestLabel: "Book your guest slot",
  donateLink: "",
  donateLabel: "Donate with PayPal",
  supporterSubject: "Thank you for your support, {name} 💛 Book your Supporter slot",
  supporterText: `Hi {name}!

Thank you so much for your donation! You help keep Ibiza Stardust Radio 100% commercial-free.

## Book your Supporter Prime-Time slot

With the button below you can now choose your Supporter Prime-Time slot for "{title}". Please book with this email address, so we can match your booking to your set.

[supporter-button]

Your upcoming show is going to be exclusively announced on our Instagram page.

Big love,
Ibiza Stardust Radio`,
  supporterLabel: "Book your Supporter slot",
  residentSubject: "{name}, become a Resident DJ on Ibiza Stardust Radio",
  residentLabel: "Open your Mission Control",
  residentLink: "", // empty = the guest's own Mission Control (mc), since 16.12.2026 residency starts there
  residentText: `Hey {name}!

## Become a Resident DJ on Ibiza Stardust Radio

We would like to invite you to become a Resident DJ on Ibiza Stardust Radio. We offer this residency only to the DJs who we think would fit perfectly in our team.

The reason why we started this program is based on our own experience as DJs and music producers. We know how important it is to play regularly, to get feedback and be able to show your work to the world. A DJ Residency at a radio station is the perfect setup that can help you to develop as a DJ, to get response from your fans, get followers, and most important - play on a regular basis!

The residencies start at 10.- € a month, and you can of course cancel any time. The residency will provide you with a lot of benefits and possibilities to grow your fanbase and popularity, and it will help you get noticed by the labels and booking agencies.

## The membership includes

• Monthly, biweekly or weekly broadcasting slots for your show, broadcasted through our multiple streaming channels
• Instagram posts for your shows
• Collaboration on Instagram posts announcing every one of your shows, making it visible for our 72.000 followers
• Reposting your original Instagram stories
• Your own Resident-Page on our website
• Participation in our special events, such as virtual and real-world festivals and parties such as residents-exclusive "ISR Resident Party 2026", coming this summer once again in Ibiza!
• Residents-only access to Ibiza Stardust Radio private Instagram chat, where you can connect with other Residents, promote your tracks, collaborate and so much more
• Ongoing promotion on our fast growing social media channels
• Weekly SoundCloud and Mixcloud-Upload
• Weekly SoundCloud-Repost
• All the needed support and expertise

## This is a (short) list of our broadcasting channels

• Apple Music LIVE radio-stream
• Deezer LIVE radio-stream
• TuneIn LIVE radio-stream - Worldwide 75 million users
• Ibiza Stardust Radio Desktop Website
• Ibiza Stardust Radio Mobile Website
• Twitch LIVE Video-stream
• Mixcloud LIVE Video-stream
• Simple Radio LIVE radio-stream
• Radio Net LIVE radio-stream
• Radio Garden LIVE radio-stream

We have 250.000 unique monthly listeners, which makes us one of the most popular independent web radio stations for house music worldwide.

Our Resident Team currently consists of more than 250 Resident DJs from Spain, Italy, UK, Ireland, Netherlands, Germany, Australia, Brazil, Canada, USA, Japan, India, Dubai, Czech Republic, South Korea, Chile, France and more.

## How to become a Resident

If you want to become a Resident DJ, just log into your Mission Control. You now have the option to become a Resident there directly.

[resident-button]

We only have a few free slots. If there are no spots available at the moment, we recommend checking your Mission Control again soon.

We hope to welcome you in our Resident Team soon!

Ibiza Stardust Radio`,
  supporterLowLink: "https://guest.ibizastardustradio.com/book/",
  supporterHighLink: "https://guest.ibizastardustradio.com/book/",
  bookedSubject: "{name}, your show is booked ✨ {date}",
  bookedText: `Hi {name}!

Thank you for booking your show "{title}" on Ibiza Stardust Radio.

## Your date

{date}, {time} (Ibiza time)

There is nothing else you need to do now: your mix is already with us.

## Your poster

A few days before your show we will publish your poster on our Instagram page and invite you as a collaborator, so the post appears on your profile too. Just accept the invitation on Instagram.

## Promote your show with Push Messages!

If you want to give your show a real boost, you can book a push message that is going be pushed to more than 12,000 of users of our iOS and Android radio app when the show starts! The app users are going to see the message on their phone screen when the show starts and will just have to click on the message to tune in live!

Unfortunately, we cannot offer this service for free because the sending of the push messages is pricey, one push message costs 0,1 cent. But we still want to give you the chance to promote your show the best way possible. That's why we are passing this to you at cost price: €11.90 per push message, paid once.

You book it in your Mission Control, in the tab Push Message:

[push-button]

Ibiza Stardust Radio`,
  reminderSubject: "Your show is coming up: {date}",
  reminderText: `Hi {name},

This event is coming up: {slot} @ {date}.

Promote your show with Push Messages!

If you want to give your show a real boost, you can book a push message that is going be pushed to more than 12,000 of users of our iOS and Android radio app when the show starts! The app users are going to see the message on their phone screen when the show starts and will just have to click on the message to tune in live!

Unfortunately, we cannot offer this service for free because the sending of the push messages is pricey, one push message costs 0,1 cent. But we still want to give you the chance to promote your show the best way possible. That's why we are passing this to you at cost price: €11.90 per push message, paid once.

You book it in your Mission Control, in the tab Push Message:

[push-button]`,
  declineSubject: "Thank you for your mix, {name}",
  declineText: `Hi {name},

thank you so much for sending us "{title}".

This time it isn't the right fit for our program, so we can't offer you a guest show right now. This is not a judgment of your talent: we receive many more mixes than we have slots.

You're very welcome to send us a new mix in the future. Keep playing and keep sharing your music!

Big love,
Ibiza Stardust Radio`,
};

const fill = (s, v) => String(s || "").replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m);

const merged = cfg => ({ ...GUEST_MAIL, ...Object.fromEntries(Object.entries(cfg || {}).filter(([, x]) => x !== "" && x != null)) });

export function guestMail(cfg, { name, title, site }) {
  const c = merged(cfg);
  return render(fill(c.subject, { name, title }), fill(c.text, { name, title }), site, { guest: [c.guestLink, c.guestLabel, true], donate: [c.donateLink, c.donateLabel, false] }, "Guest show", "Your mix is going out to the world");
}

// after a donation: the supporter booking link for the donor's tier ("low" under 20 €, "high" from 20 €)
export function supporterMail(cfg, { name, title, site, tier }) {
  const c = merged(cfg);
  const link = tier === "high" ? c.supporterHighLink : c.supporterLowLink;
  return render(fill(c.supporterSubject, { name, title }), fill(c.supporterText, { name, title }), site, { supporter: [link, c.supporterLabel, true] }, "Supporter", "Thank you for your support");
}

const REPLACED = `## Your guest slot is cancelled

Your Supporter slot replaces your guest slot on {replaced} (Ibiza time). We have cancelled the guest slot, and your mix will be broadcast in your Supporter slot instead.`;

// after the guest / supporter booked their hour on the booking page (sent by the calendar sync, scripts/sync_calendar.py)
// replaced = the earlier guest slot this Supporter slot replaced ("Tuesday, 30 March 2027, 07:00 – 08:00"): one more section
// right after the date (Dragan 24.12.2026), also when ISR has its own text on the admin page.
export function bookedMail(cfg, { name, title, site, date, time, mc, replaced }) {
  const c = merged(cfg), v = { name, title, date, time };
  let text = c.bookedText;
  if (replaced) {
    const parts = text.trim().split(/\n{2,}/), at = parts.findIndex(p => p.includes("{date}"));
    parts.splice(at < 0 ? 1 : at + 1, 0, ...REPLACED.split("\n\n"));
    text = parts.join("\n\n"); v.replaced = replaced;
  }
  return render(fill(c.bookedSubject, v), pushPart(fill(text, v), mc), site, pushButton(mc), "Your show", "You're booked");
}

// one week before the show: reminder plus the push-message offer (sent by the calendar sync)
export function reminderMail(cfg, { name, title, site, date, time, slot, mc }) {
  const c = merged(cfg), v = { name, title, date: time ? `${date}, ${time}` : date, slot };
  return render(fill(c.reminderSubject, v), pushPart(fill(c.reminderText, v), mc), site, pushButton(mc), "Your show", "Your show is coming up");
}

// Push messages are booked in Mission Control since 15.12.2026, no more Stripe; guests pay each push once with PayPal (16.12.2026)
// link. mc = the guest's own Mission Control link (resident/?guest=<key>#push). Texts saved on the admin page before that
// still carry the Stripe paragraph and the old price: both are swapped here, so no old link goes out.
const STRIPE = /To book the service just click on the payment link:\s*\n\s*https:\/\/buy\.stripe\.com\/\S+/g;
function pushPart(text, mc) {
  if (!mc) return text.replace(/\n*\[push-button\]/g, "");
  return text.replace(STRIPE, "You book it in your Mission Control, in the tab Push Message:\n\n[push-button]")
    .replace("That's why we are passing this to you at the cost price of €12!", "That's why we are passing this to you at cost price: €11.90 per push message, paid once.");
}
const pushButton = mc => mc ? { push: [mc, "Book your push message", false] } : {};

// "Thank you, but not this time" for declined mixes; no buttons
export function declineMail(cfg, { name, title, site }) {
  const c = merged(cfg);
  return render(fill(c.declineSubject, { name, title }), fill(c.declineText, { name, title }), site, {}, "Your submission", "Thank you for your mix");
}

// 3 days after the acceptance: invitation to become a Resident DJ (sent by the calendar sync, scripts/resident_invites.py).
// Since 16.12.2026 (Dragan) the way in is the guest's own Mission Control (mc = resident/?guest=<key>), where invited guests
// get a "Become a Resident" button (resident/guest.js); no more Patreon link in the mail. Texts saved on the admin page
// before that still point to Patreon: those parts fall back to the defaults, so no old Patreon invitation goes out.
const OLD = x => /patreon/i.test(String(x || ""));
export function residentMail(cfg, { name, title, site, mc }) {
  const c = merged(cfg);
  for (const k of ["residentText", "residentLabel", "residentLink"]) if (OLD(c[k])) c[k] = GUEST_MAIL[k];
  const link = c.residentLink || mc || site + "resident/";
  return render(fill(c.residentSubject, { name, title }), fill(c.residentText, { name, title }), site, { resident: [link, c.residentLabel, true] }, "Residency", "Become a Resident DJ");
}

// Two looks: guests get the plain light layout in the friendly IBIZA blue of the logo; Resident DJs (opts.theme "gold")
// get the dark gold layout of the welcome mail (portal/welcome-mail.js).
const THEMES = {
  blue: { accent: "#5568AC", line: "#8391C3", page: "#f4f4f4", card: "#ffffff", border: "#e2e2e2", text: "#222222", small: "#777777", onAccent: "#ffffff", logo: "img/mail-logo.png", round: false, scheme: "light" },
  gold: { accent: "#fbbe48", line: "#3a2f1c", page: "#0d0b09", card: "#16130f", border: "#3a2f1c", text: "#e8e2d8", small: "#8d857a", onAccent: "#16130f", logo: "img/logo-512.png", round: true, scheme: "dark" },
};
// opts.image: a picture (e.g. the track cover) under the headline; opts.footer: the last line of the small print; opts.theme: "gold" for residents
export function render(subject, body, site, buttons, kicker = "Guest show", headline = "", opts = {}) {
  const S = esc(site), F = "Helvetica Neue,Helvetica,Arial,sans-serif", T = THEMES[opts.theme] || THEMES.blue, ACCENT = T.accent, gold = T.round;
  const button = (href, label, solid) => href ? `<tr><td align="center" style="padding:8px 40px 24px 40px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" ${solid ? `bgcolor="${ACCENT}"` : ""} style="border-radius:${gold ? 99 : 6}px;${solid ? "" : `border:1.5px solid ${ACCENT}`}">
      <a href="${esc(href)}" style="display:inline-block;min-width:200px;padding:14px 30px;font:600 16px/20px ${F};color:${solid ? T.onAccent : ACCENT};text-decoration:none;border-radius:${gold ? 99 : 6}px">${esc(label)}</a>
    </td></tr></table></td></tr>` : "";
  const link = t => t.replace(/\b(https?:\/\/[^\s<]+[^\s<.,!?)])/g, (m, u) => `<a href="${u}" style="color:${ACCENT};text-decoration:underline">${u.replace(/^https?:\/\//, "")}</a>`);
  const used = new Set();
  const blocks = body.trim().split(/\n{2,}/);
  const paras = blocks.map(p => {
    const m = p.trim().match(/^\[(\w+)-button\]$/);
    if (m) { used.add(m[1]); return buttons[m[1]] ? button(...buttons[m[1]]) : ""; }
    // a row of example pictures (opts.examples: image URLs), e.g. the model photos in the photo-standard mail
    if (p.trim() === "[examples]") return (opts.examples || []).length ? `<tr><td align="center" style="padding:4px 34px 18px 34px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${opts.examples.map(u => `<td style="padding:0 4px"><img src="${esc(u)}" width="150" height="188" alt="" style="display:block;border:0;width:150px;max-width:100%;height:auto;border-radius:8px"></td>`).join("")}</tr></table></td></tr>` : "";
    if (/^##\s/.test(p)) return `<tr><td style="padding:14px 40px 8px 40px;font:700 18px/25px ${F};color:${ACCENT}">${esc(p.replace(/^##\s*/, ""))}</td></tr>`;
    return `<tr><td style="padding:0 40px 14px 40px;font:400 16px/25px ${F};color:${T.text}">${link(esc(p)).replace(/\n/g, "<br>")}</td></tr>`;
  }).join("") + Object.entries(buttons).filter(([k]) => !used.has(k)).map(([, b]) => button(...b)).join("");
  const pre = esc((blocks.find((p, i) => i > 0 && !/^(##|\[)/.test(p)) || "").slice(0, 140));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${T.scheme}"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${T.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${pre}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${T.page}" style="background:${T.page}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${T.card}" style="max-width:600px;background:${T.card};border:1px solid ${T.border}${gold ? ";border-radius:20px" : ""}">
  <tr><td align="center" style="padding:36px 32px 8px 32px">${gold ? `<img src="${S}${T.logo}" width="112" height="112" alt="Ibiza Stardust Radio" style="display:block;border:0;width:112px;height:112px;border-radius:56px;box-shadow:0 0 24px rgba(251,190,72,.45)">` : `<img src="${S}${T.logo}" width="120" alt="Ibiza Stardust Radio" style="display:block;border:0;width:120px;height:auto">`}</td></tr>
  ${gold && kicker ? `<tr><td align="center" style="padding:20px 32px 0 32px;font:600 12px/16px ${F};letter-spacing:3px;text-transform:uppercase;color:${ACCENT}">${esc(kicker)}</td></tr>` : ""}
  ${headline ? `<tr><td align="center" style="padding:18px 40px 6px 40px;${gold ? `font:300 28px/34px ${F};color:#ffffff` : `font:700 24px/31px ${F};color:${ACCENT}`}">${esc(headline)}</td></tr>` : ""}
  ${opts.image ? `<tr><td align="center" style="padding:18px 40px 0 40px"><img src="${esc(opts.image)}" width="240" height="240" alt="" style="display:block;border:0;width:240px;height:240px;border-radius:8px;object-fit:cover"></td></tr>` : ""}
  <tr><td style="padding:18px 40px 26px 40px"><div style="height:1px;line-height:1px;background:${T.line}">&nbsp;</div></td></tr>
  ${paras}
  <tr><td style="padding:0 0 18px 0">&nbsp;</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px"><tr><td align="center" style="padding:20px 16px;font:400 12px/19px ${F};color:${T.small}">
  Ibiza Stardust Radio · Cala Llonga s.n., 07849 Ibiza<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:${gold ? T.small : ACCENT}">Instagram</a> &nbsp;·&nbsp; <a href="https://linktr.ee/ibizastardustradio" style="color:${gold ? T.small : ACCENT}">Listen live</a>${opts.noSite ? "" : ` &nbsp;·&nbsp; <a href="${S}" style="color:${gold ? T.small : ACCENT}">Website</a>`}<br>
  ${esc(opts.footer || "You got this email because you sent a mix to Ibiza Stardust Radio.")}
</td></tr></table>
</td></tr></table></body></html>`;
  const btext = ([href, label]) => href ? `${label}:\n${href}` : "";
  const text = body.trim().replace(/^\[examples\]$/m, (opts.examples || []).join("\n")).replace(/^\[(\w+)-button\]$/gm, (m, k) => buttons[k] ? btext(buttons[k]) : "").replace(/^##\s*/gm, "").replace(/\n{3,}/g, "\n\n")
    + Object.entries(buttons).filter(([k, b]) => b[0] && !new RegExp(`^\\[${k}-button\\]$`, "m").test(body)).map(([, b]) => "\n\n" + btext(b)).join("")
    + `\n\nIbiza Stardust Radio · Cala Llonga s.n., 07849 Ibiza\nhttps://www.instagram.com/ibizastardustradio`;
  return { subject, html, text };
}
