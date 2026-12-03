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
  supporterLowLink: "https://koalendar.com/e/supporterxs",
  supporterHighLink: "https://koalendar.com/e/supporterx",
  declineSubject: "Thank you for your mix, {name}",
  declineText: `Hi {name},

thank you so much for sending us "{title}" and for thinking of Ibiza Stardust Radio. We listened to every minute.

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

// "Thank you, but not this time" for declined mixes; no buttons
export function declineMail(cfg, { name, title, site }) {
  const c = merged(cfg);
  return render(fill(c.declineSubject, { name, title }), fill(c.declineText, { name, title }), site, {}, "Your submission", "Thank you for your mix");
}

function render(subject, body, site, buttons, kicker = "Guest show", headline = "") {
  const S = esc(site), F = "Helvetica Neue,Helvetica,Arial,sans-serif";
  const button = (href, label, solid) => href ? `<tr><td align="center" style="padding:10px 40px 26px 40px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" ${solid ? 'bgcolor="#fbbe48"' : ""} style="border-radius:12px;${solid ? "background:linear-gradient(135deg,#ffd27a,#f5a524);box-shadow:0 6px 20px rgba(245,165,36,.35)" : "border:1.5px solid #fbbe48"}">
      <a href="${esc(href)}" style="display:inline-block;min-width:220px;padding:17px 36px;font:700 16px/20px ${F};letter-spacing:.3px;color:${solid ? "#1a1408" : "#fbbe48"};text-decoration:none;border-radius:12px">${esc(label)} &rarr;</a>
    </td></tr></table></td></tr>` : "";
  const link = t => t.replace(/\b(https?:\/\/[^\s<]+[^\s<.,!?)])/g, (m, u) => `<a href="${u}" style="color:#fbbe48;font-weight:600;text-decoration:none;border-bottom:1px solid rgba(251,190,72,.5)">${u.replace(/^https?:\/\//, "")}</a>`);
  const used = new Set();
  const blocks = body.trim().split(/\n{2,}/);
  const paras = blocks.map((p, i) => {
    const m = p.trim().match(/^\[(\w+)-button\]$/);
    if (m) { used.add(m[1]); return buttons[m[1]] ? button(...buttons[m[1]]) : ""; }
    if (/^##\s/.test(p)) return `<tr><td style="padding:18px 40px 0 40px"><div style="height:1px;line-height:1px;background:#3a2f1c">&nbsp;</div></td></tr>
      <tr><td style="padding:26px 40px 12px 40px;font:700 20px/27px ${F};color:#fbbe48">${esc(p.replace(/^##\s*/, ""))}</td></tr>`;
    if (i === 0 && /^(hi|hey|hello|dear)\b/i.test(p)) return `<tr><td style="padding:0 40px 14px 40px;font:600 19px/27px ${F};color:#f6efe4">${esc(p)}</td></tr>`;
    return `<tr><td style="padding:0 40px 16px 40px;font:400 16px/26px ${F};color:#d6cec2">${link(esc(p)).replace(/\n/g, "<br>")}</td></tr>`;
  }).join("") + Object.entries(buttons).filter(([k]) => !used.has(k)).map(([, b]) => button(...b)).join("");
  const pre = esc((blocks.find((p, i) => i > 0 && !/^(##|\[)/.test(p)) || "").slice(0, 140));
  const pill = (href, label) => `<a href="${href}" style="display:inline-block;margin:0 4px 8px 4px;padding:8px 16px;border:1px solid #3a2f1c;border-radius:99px;font:600 12px/16px ${F};color:#cfc8bd;text-decoration:none">${label}</a>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${pre}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0c0b0a" style="background:#0c0b0a"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#16130f" style="max-width:600px;background:#16130f;border:1px solid #2e2618;border-radius:22px;overflow:hidden">
  <tr><td align="center" bgcolor="#1f1910" style="padding:44px 32px 34px 32px;background:#1f1910;background-image:radial-gradient(circle at 50% 0%,#3a2a10 0%,#1f1910 55%,#16130f 100%)">
    <img src="${S}img/logo-512.png" width="104" height="104" alt="Ibiza Stardust Radio" style="display:block;border:0;width:104px;height:104px;border-radius:52px;box-shadow:0 0 30px rgba(251,190,72,.5)">
    <div style="padding-top:22px;font:700 11px/16px ${F};letter-spacing:3.5px;text-transform:uppercase;color:#fbbe48">${esc(kicker)}</div>
    ${headline ? `<div style="padding-top:10px;font:300 30px/38px ${F};color:#f6efe4">${esc(headline)}</div>` : ""}
  </td></tr>
  <tr><td style="padding:0 40px"><div style="height:2px;line-height:2px;background:linear-gradient(90deg,rgba(251,190,72,0),#fbbe48,rgba(251,190,72,0))">&nbsp;</div></td></tr>
  <tr><td style="padding:34px 0 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${paras}</table></td></tr>
  <tr><td style="padding:0 0 22px 0">&nbsp;</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px"><tr><td align="center" style="padding:26px 16px 8px 16px">
  ${pill("https://www.instagram.com/ibizastardustradio", "Instagram")}${pill("https://linktr.ee/ibizastardustradio", "Listen live")}${pill(S, "Website")}
</td></tr><tr><td align="center" style="padding:6px 16px 24px 16px;font:400 12px/19px ${F};color:#6b645b">
  Ibiza Stardust Radio · Cala Llonga s.n., 07849 Ibiza<br>You got this email because you sent a mix to Ibiza Stardust Radio.
</td></tr></table>
</td></tr></table></body></html>`;
  const btext = ([href, label]) => href ? `${label}:\n${href}` : "";
  const text = body.trim().replace(/^\[(\w+)-button\]$/gm, (m, k) => buttons[k] ? btext(buttons[k]) : "").replace(/^##\s*/gm, "").replace(/\n{3,}/g, "\n\n")
    + Object.entries(buttons).filter(([k, b]) => b[0] && !new RegExp(`^\\[${k}-button\\]$`, "m").test(body)).map(([, b]) => "\n\n" + btext(b)).join("")
    + `\n\nIbiza Stardust Radio · Cala Llonga s.n., 07849 Ibiza\nhttps://www.instagram.com/ibizastardustradio`;
  return { subject, html, text };
}
