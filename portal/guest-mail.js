// "Your mix is accepted" email for guest DJs (sent by the "Trigger Email" Firebase extension from the `mail` collection).
// Dragan edits subject, text and links on the admin page (config/guestMail); these are the defaults.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// In the texts: a paragraph "## Heading" becomes a heading, [guest-button] / [donate-button] on their own line put the
// booking / donation button exactly there (otherwise they go at the end), and web addresses become links.
export const GUEST_MAIL = {
  subject: "Your set was accepted, {name} ✨ Ibiza Stardust Radio",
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
Dragan & the Ibiza Stardust Radio family`,
  supporterLabel: "Book your Supporter slot",
  supporterLowLink: "https://koalendar.com/e/supporterxs",
  supporterHighLink: "https://koalendar.com/e/supporterx",
  declineSubject: "Thank you for your mix, {name}",
  declineText: `Hi {name},

thank you so much for sending us "{title}" and for thinking of Ibiza Stardust Radio. We listened to every minute.

This time it isn't the right fit for our program, so we can't offer you a guest show right now. This is not a judgment of your talent: we receive many more mixes than we have slots.

You're very welcome to send us a new mix in the future. Keep playing and keep sharing your music!

Big love,
Dragan & the Ibiza Stardust Radio family`,
};

const fill = (s, v) => String(s || "").replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m);

const merged = cfg => ({ ...GUEST_MAIL, ...Object.fromEntries(Object.entries(cfg || {}).filter(([, x]) => x !== "" && x != null)) });

export function guestMail(cfg, { name, title, site }) {
  const c = merged(cfg);
  return render(fill(c.subject, { name, title }), fill(c.text, { name, title }), site, { guest: [c.guestLink, c.guestLabel, true], donate: [c.donateLink, c.donateLabel, false] });
}

// after a donation: the supporter booking link for the donor's tier ("low" under 20 €, "high" from 20 €)
export function supporterMail(cfg, { name, title, site, tier }) {
  const c = merged(cfg);
  const link = tier === "high" ? c.supporterHighLink : c.supporterLowLink;
  return render(fill(c.supporterSubject, { name, title }), fill(c.supporterText, { name, title }), site, { supporter: [link, c.supporterLabel, true] }, "Supporter");
}

// "Thank you, but not this time" for declined mixes; no buttons
export function declineMail(cfg, { name, title, site }) {
  const c = merged(cfg);
  return render(fill(c.declineSubject, { name, title }), fill(c.declineText, { name, title }), site, {}, "Your mix");
}

function render(subject, body, site, buttons, kicker = "Guest show") {
  const S = esc(site);
  const button = (href, label, solid) => href ? `<tr><td align="center" style="padding:8px 32px 14px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" ${solid ? 'bgcolor="#fbbe48"' : ""} style="border-radius:99px;${solid ? "" : "border:1px solid #fbbe48"}">
      <a href="${esc(href)}" style="display:inline-block;padding:15px 34px;font:600 16px/20px Helvetica,Arial,sans-serif;color:${solid ? "#16130f" : "#fbbe48"};text-decoration:none;border-radius:99px">${esc(label)}</a>
    </td></tr></table></td></tr>` : "";
  const link = t => t.replace(/\b(https?:\/\/[^\s<]+[^\s<.,!?)])/g, '<a href="$1" style="color:#fbbe48">$1</a>');
  const used = new Set();
  const paras = body.trim().split(/\n{2,}/).map(p => {
    const m = p.trim().match(/^\[(\w+)-button\]$/);
    if (m) { used.add(m[1]); return buttons[m[1]] ? button(...buttons[m[1]]) : ""; }
    if (/^##\s/.test(p)) return `<tr><td style="padding:14px 36px 10px 36px;font:600 19px/26px Helvetica,Arial,sans-serif;color:#fbbe48">${esc(p.replace(/^##\s*/, ""))}</td></tr>`;
    return `<tr><td style="padding:0 36px 16px 36px;font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd">${link(esc(p)).replace(/\n/g, "<br>")}</td></tr>`;
  }).join("") + Object.entries(buttons).filter(([k]) => !used.has(k)).map(([, b]) => button(...b)).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0c0b0a"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#16130f;border:1px solid #3a2f1c;border-radius:20px">
  <tr><td align="center" style="padding:40px 32px 8px 32px">
    <img src="${S}img/logo-512.png" width="112" height="112" alt="Ibiza Stardust Radio" style="display:block;border:0;width:112px;height:112px;border-radius:56px;box-shadow:0 0 24px rgba(251,190,72,.45)">
  </td></tr>
  <tr><td align="center" style="padding:20px 32px 24px 32px;font:600 12px/16px Helvetica,Arial,sans-serif;letter-spacing:3px;text-transform:uppercase;color:#fbbe48">${esc(kicker)}</td></tr>
  ${paras}
  <tr><td style="padding:0 0 24px 0"></td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px;font:400 12px/18px Helvetica,Arial,sans-serif;color:#6b645b">
  Ibiza Stardust Radio · Cala Llonga s.n., 07849 Ibiza<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:#8d857a">Instagram</a> &nbsp;·&nbsp; <a href="${S}" style="color:#8d857a">Website</a><br><br>
  You got this email because you sent a mix to Ibiza Stardust Radio.
</td></tr></table>
</td></tr></table></body></html>`;
  const btext = ([href, label]) => href ? `${label}:\n${href}` : "";
  const text = body.trim().replace(/^\[(\w+)-button\]$/gm, (m, k) => buttons[k] ? btext(buttons[k]) : "").replace(/^##\s*/gm, "").replace(/\n{3,}/g, "\n\n")
    + Object.entries(buttons).filter(([k, b]) => b[0] && !new RegExp(`^\\[${k}-button\\]$`, "m").test(body)).map(([, b]) => "\n\n" + btext(b)).join("")
    + `\n\nIbiza Stardust Radio · Cala Llonga s.n., 07849 Ibiza\nhttps://www.instagram.com/ibizastardustradio`;
  return { subject, html, text };
}
