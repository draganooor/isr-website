// "Your mix is accepted" email for guest DJs (sent by the "Trigger Email" Firebase extension from the `mail` collection).
// Dragan edits subject, text and links on the admin page (config/guestMail); these are the defaults.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const GUEST_MAIL = {
  subject: "Your mix is in, {name} ✨ Book your guest show on Ibiza Stardust Radio",
  text: `Hi {name},

thank you for sending us "{title}". We listened and we love it: you're invited to play a guest show on Ibiza Stardust Radio!

Book your slot with the button below. Guest slots are limited, so the next free dates are usually a few months ahead. Please book with this email address, so we can match your booking to your mix.

Want an earlier date and better times? Support the radio with a donation and you get our supporter booking link with earlier slots. Every donation keeps the station running, thank you!

Every guest DJ plays one show with us. After your show you can apply to become a resident.

Big love,
Dragan & the Ibiza Stardust Radio family`,
  guestLink: "",
  guestLabel: "Book your guest slot",
  donateLink: "",
  donateLabel: "Donate for an earlier slot",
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
  return render(fill(c.subject, { name, title }), fill(c.text, { name, title }), site, [[c.guestLink, c.guestLabel, true], [c.donateLink, c.donateLabel, false]]);
}

// "Thank you, but not this time" for declined mixes; no buttons
export function declineMail(cfg, { name, title, site }) {
  const c = merged(cfg);
  return render(fill(c.declineSubject, { name, title }), fill(c.declineText, { name, title }), site, [], "Your mix");
}

function render(subject, body, site, buttons, kicker = "Guest show") {
  const S = esc(site);
  const paras = body.split(/\n{2,}/).map(p => `<tr><td style="padding:0 36px 16px 36px;font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd">${esc(p).replace(/\n/g, "<br>")}</td></tr>`).join("");
  const button = (href, label, solid) => href ? `<tr><td align="center" style="padding:8px 32px 14px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" ${solid ? 'bgcolor="#fbbe48"' : ""} style="border-radius:99px;${solid ? "" : "border:1px solid #fbbe48"}">
      <a href="${esc(href)}" style="display:inline-block;padding:15px 34px;font:600 16px/20px Helvetica,Arial,sans-serif;color:${solid ? "#16130f" : "#fbbe48"};text-decoration:none;border-radius:99px">${esc(label)}</a>
    </td></tr></table></td></tr>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0c0b0a"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#16130f;border:1px solid #3a2f1c;border-radius:20px">
  <tr><td align="center" style="padding:40px 32px 8px 32px">
    <img src="${S}img/logo-512.png" width="112" height="112" alt="Ibiza Stardust Radio" style="display:block;border:0;width:112px;height:112px;border-radius:56px;box-shadow:0 0 24px rgba(251,190,72,.45)">
  </td></tr>
  <tr><td align="center" style="padding:20px 32px 24px 32px;font:600 12px/16px Helvetica,Arial,sans-serif;letter-spacing:3px;text-transform:uppercase;color:#fbbe48">${esc(kicker)}</td></tr>
  ${paras}
  ${buttons.map(b => button(...b)).join("")}
  <tr><td style="padding:0 0 24px 0"></td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px;font:400 12px/18px Helvetica,Arial,sans-serif;color:#6b645b">
  Ibiza Stardust Radio<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:#8d857a">Instagram</a> &nbsp;·&nbsp; <a href="${S}" style="color:#8d857a">Website</a><br><br>
  You got this email because you sent a mix to Ibiza Stardust Radio.
</td></tr></table>
</td></tr></table></body></html>`;
  const text = body + buttons.filter(b => b[0]).map(([href, label]) => `\n\n${label}:\n${href}`).join("")
    + `\n\nIbiza Stardust Radio\nhttps://www.instagram.com/ibizastardustradio`;
  return { subject, html, text };
}
