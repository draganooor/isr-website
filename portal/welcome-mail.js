// Welcome email for a new resident (sent by the "Trigger Email" Firebase extension from the `mail` collection).
// Table layout + inline styles so it looks right in Gmail, Apple Mail and Outlook.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// self: the DJ created the login themselves (resident/ sign-up), so the button just opens the resident area
// patreon: the login was made by the Patreon sync for a new member (scripts/patreon_logins.py); the button opens the
// resident area, where the DJ sets a password with "Forgot password" (reset codes only last an hour)
export function welcomeMail({ name, link, site, self = false, patreon = false, email = "" }) {
  if (patreon) self = true;
  const n = esc(name), L = esc(link), S = esc(site);
  const subject = `Welcome to Ibiza Stardust Radio, ${name} ✨`;
  const row = (icon, title, text) => `<tr><td style="padding:0 0 18px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td valign="top" style="width:40px;font-size:22px;line-height:28px">${icon}</td>
    <td valign="top" style="font:400 15px/22px Helvetica,Arial,sans-serif;color:#e9e4dc"><b style="color:#ffffff;font-weight:600">${title}</b><br>${text}</td></tr></table></td></tr>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a">
<div style="display:none;max-height:0;overflow:hidden">Your resident area is ready. ${patreon ? "Set your password and book your first slot." : self ? "Log in and book your first slot." : "Set your password and upload your first show."}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0c0b0a"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#16130f;border:1px solid #3a2f1c;border-radius:20px">
  <tr><td align="center" style="padding:40px 32px 8px 32px">
    <img src="${S}img/logo-512.png" width="112" height="112" alt="Ibiza Stardust Radio" style="display:block;border:0;width:112px;height:112px;border-radius:56px;box-shadow:0 0 24px rgba(251,190,72,.45)">
  </td></tr>
  <tr><td align="center" style="padding:20px 32px 0 32px;font:600 12px/16px Helvetica,Arial,sans-serif;letter-spacing:3px;text-transform:uppercase;color:#fbbe48">Resident area</td></tr>
  <tr><td align="center" style="padding:10px 32px 0 32px;font:300 30px/36px Helvetica,Arial,sans-serif;color:#ffffff">Welcome to the family, ${n}</td></tr>
  <tr><td align="center" style="padding:16px 36px 0 36px;font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd">
    You're now a resident on Ibiza Stardust Radio. Your own resident area is ready: one place to book your slots, upload your shows and tracks, read your chats, keep your page on our website up to date and much more.
  </td></tr>
  <tr><td align="center" style="padding:30px 32px 6px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#fbbe48" style="border-radius:99px">
      <a href="${L}" style="display:inline-block;padding:15px 34px;font:600 16px/20px Helvetica,Arial,sans-serif;color:#16130f;text-decoration:none;border-radius:99px">${self ? "Open your resident area" : "Set your password"}</a>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:8px 32px 0 32px;font:400 13px/19px Helvetica,Arial,sans-serif;color:#8d857a">${patreon ? `First time? Enter ${esc(email)} and tap "First time or forgot your password?" to set your password.` : self ? "Log in with the email and password you chose." : "The button works once and stays valid for 30 days."}</td></tr>
  ${patreon ? `<tr><td align="center" style="padding:18px 36px 0 36px;font:400 14px/21px Helvetica,Arial,sans-serif;color:#cfc8bd">Got a Patreon message with links and forms? You don't need them: everything now happens in your resident area.</td></tr>` : ""}
  <tr><td style="padding:34px 40px 8px 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #3a2f1c"><tr><td style="padding-top:26px"></td></tr>
    ${row("📅", "Book your slot", "Pick a day and a time in the calendar. That's always the first step.")}
    ${row("🎧", "Upload your shows", "MP3 or WAV, big files are fine. Add your Instagram caption and a portrait photo of you, we share it on @ibizastardustradio.")}
    ${row("🎶", "Get your tracks on air", "Upload your own tracks for our daily rotation. In \"Your Tracks\" you see every time one is played.")}
    ${row("💬", "Read your chats", "Everything listeners write in the live chat and under our #isrlive post during your show, collected for you.")}
    ${row("✨", "Keep your page fresh", "Update your bio, photo and links whenever you like. We give it a quick look, then it goes live.")}
  </table></td></tr>
  <tr><td align="center" style="padding:6px 36px 36px 36px;font:400 14px/22px Helvetica,Arial,sans-serif;color:#8d857a">
    Later you log in any time at<br><a href="${S}resident/" style="color:#fbbe48;text-decoration:none">${S.replace(/^https:\/\//, "")}resident</a>
  </td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px;font:400 12px/18px Helvetica,Arial,sans-serif;color:#6b645b">
  Ibiza Stardust Radio · House, deep, afro and melodic from residents around the world<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:#8d857a">Instagram</a><br><br>
  ${patreon ? "You got this email because you became a resident on our Patreon." : self ? "You got this email because you created a login for the resident area." : "You got this email because ISR added you as a resident."} Not you? Just ignore it.
</td></tr></table>
</td></tr></table></body></html>`;
  const text = `Welcome to the family, ${name}!

You're now a resident on Ibiza Stardust Radio. Your resident area is ready: book your slots, upload your shows with your Instagram caption, get your tracks into our daily rotation, read your chats, keep your page on our website up to date and much more.

${patreon ? `Open your resident area. First time? Enter ${email} and tap "First time or forgot your password?" to set your password:` : self ? "Open your resident area and log in with the email and password you chose:" : "Set your password (works once, valid for 30 days):"}
${link}
${patreon ? "\nGot a Patreon message with links and forms? You don't need them: everything now happens in your resident area.\n" : ""}

Later you log in any time at ${site}resident/

Ibiza Stardust Radio
https://www.instagram.com/ibizastardustradio`;
  return { subject, html, text };
}
