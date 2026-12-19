// Invitation for former residents to a 14-day preview of Mission Control (Dragan 19.12.2026, scripts/preview_invites.py).
// Sent from info@ (former residents, Dragan 14.12.2026). Same look as the welcome mail (portal/welcome-mail.js).
// The button opens resident/?invite=<token>: the DJ picks a password, then sees Mission Control in preview mode.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function previewMail({ name, link, site }) {
  const n = esc(name), L = esc(link), S = esc(site);
  const subject = `${name}, take a look at our new Mission Control ✨`;
  const row = (icon, title, text) => `<tr><td style="padding:0 0 18px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td valign="top" style="width:40px;font-size:22px;line-height:28px">${icon}</td>
    <td valign="top" style="font:400 15px/22px Helvetica,Arial,sans-serif;color:#e9e4dc"><b style="color:#ffffff;font-weight:600">${title}</b><br>${text}</td></tr></table></td></tr>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a">
<div style="display:none;max-height:0;overflow:hidden">Look around Mission Control for 14 days, free and with no obligation.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0c0b0a"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#16130f;border:1px solid #3a2f1c;border-radius:20px">
  <tr><td align="center" style="padding:40px 32px 8px 32px">
    <img src="${S}img/logo-512.png" width="112" height="112" alt="Ibiza Stardust Radio" style="display:block;border:0;width:112px;height:112px;border-radius:56px;box-shadow:0 0 24px rgba(251,190,72,.45)">
  </td></tr>
  <tr><td align="center" style="padding:20px 32px 0 32px;font:600 12px/16px Helvetica,Arial,sans-serif;letter-spacing:3px;text-transform:uppercase;color:#fbbe48">Mission Control</td></tr>
  <tr><td align="center" style="padding:10px 32px 0 32px;font:300 30px/36px Helvetica,Arial,sans-serif;color:#ffffff">We miss you, ${n}</td></tr>
  <tr><td align="center" style="padding:16px 36px 0 36px;font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd">
    We've built something new for our residents: Mission Control, one place for everything at Ibiza Stardust Radio. As a former resident, you're invited to look around for 14 days, free and with no obligation.
  </td></tr>
  <tr><td align="center" style="padding:30px 32px 6px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#fbbe48" style="border-radius:99px">
      <a href="${L}" style="display:inline-block;padding:15px 34px;font:600 16px/20px Helvetica,Arial,sans-serif;color:#16130f;text-decoration:none;border-radius:99px">Open my preview</a>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:8px 32px 0 32px;font:400 13px/19px Helvetica,Arial,sans-serif;color:#8d857a">Choose a password and you're in. The button stays valid for 30 days, your 14 days start when you first open Mission Control.</td></tr>
  <tr><td style="padding:34px 40px 8px 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #3a2f1c"><tr><td style="padding-top:26px"></td></tr>
    ${row("💬", "Community chat", "Residents from all over the world in one chat. Everyone reads every message in their own language. In your preview you can read along.")}
    ${row("📅", "Book your slot", "All open slots in one calendar, booked with one tap. In your preview you can see the calendar.")}
    ${row("🎧", "Shows, tracks and your page", "Upload your shows with your Instagram caption, get your tracks into our daily rotation and keep your page on our website up to date.")}
    ${row("🎡", "And much more", "Prize wheel, push messages in our app, your show archive and the ISR shop.")}
  </table></td></tr>
  <tr><td align="center" style="padding:6px 36px 14px 36px;font:400 15px/23px Helvetica,Arial,sans-serif;color:#cfc8bd">
    Want to come back? Rejoin as a resident on Patreon and your login becomes your full Mission Control within a few minutes, nothing else to do.
  </td></tr>
  <tr><td align="center" style="padding:0 32px 36px 32px"><a href="${S}join/#tiers" style="font:600 15px/20px Helvetica,Arial,sans-serif;color:#fbbe48;text-decoration:none">See all residencies →</a></td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px;font:400 12px/18px Helvetica,Arial,sans-serif;color:#6b645b">
  Ibiza Stardust Radio · House, deep, afro and melodic from residents around the world<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:#8d857a">Instagram</a><br><br>
  You got this email because you were a resident on Ibiza Stardust Radio.
</td></tr></table>
</td></tr></table></body></html>`;
  const text = `We miss you, ${name}!

We've built something new for our residents: Mission Control, one place for everything at Ibiza Stardust Radio. As a former resident, you're invited to look around for 14 days, free and with no obligation.

Open your preview (choose a password and you're in; the link stays valid for 30 days, your 14 days start when you first open Mission Control):
${link}

- Community chat: residents from all over the world in one chat. Everyone reads every message in their own language. In your preview you can read along.
- Book your slot: all open slots in one calendar, booked with one tap. In your preview you can see the calendar.
- Shows, tracks and your page: upload your shows with your Instagram caption, get your tracks into our daily rotation and keep your page on our website up to date.
- And much more: prize wheel, push messages in our app, your show archive and the ISR shop.

Want to come back? Rejoin as a resident on Patreon and your login becomes your full Mission Control within a few minutes, nothing else to do.
All residencies: ${site}join/#tiers

Ibiza Stardust Radio
https://www.instagram.com/ibizastardustradio`;
  return { subject, html, text };
}
