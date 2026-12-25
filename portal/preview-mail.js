// Invitation for former residents to a 14-day preview of Mission Control (Dragan 19.12.2026, scripts/preview_invites.py).
// Rebuilt 25.12.2026 (Dragan): first how far ISR has come, then the new website as the residents' stage, then Mission Control.
// Sent from info@ (former residents, Dragan 14.12.2026). Same look as the welcome mail (portal/welcome-mail.js).
// The button opens resident/?invite=<token>: the DJ picks a password, then sees Mission Control in preview mode.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function previewMail({ name, link, site }) {
  const n = esc(name), L = esc(link), S = esc(site);
  const subject = `${name}, a lot has happened at Ibiza Stardust Radio ✨`;
  const P = (t, pad = "16px 36px 0 36px") => `<tr><td style="padding:${pad};font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd">${t}</td></tr>`;
  const H = t => `<tr><td style="padding:30px 36px 0 36px;font:600 12px/16px Helvetica,Arial,sans-serif;letter-spacing:3px;text-transform:uppercase;color:#fbbe48">${t}</td></tr>`;
  const row = (icon, title, text) => `<tr><td style="padding:0 0 16px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td valign="top" style="width:40px;font-size:22px;line-height:28px">${icon}</td>
    <td valign="top" style="font:400 15px/22px Helvetica,Arial,sans-serif;color:#e9e4dc"><b style="color:#ffffff;font-weight:600">${title}</b><br>${text}</td></tr></table></td></tr>`;
  const ROWS = [
    ["🎧", "Your set, your spotlight", "When your show is on air, you're the star: your photo appears big on our homepage, and soon in our new apps too, with your bio and all your social links right below."],
    ["📅", "Your next shows, one click away", "While your show is on air, listeners also see all your upcoming booked shows and add them to their calendar with one click."],
    ["📣", "Every show promoted", "An Instagram collab poster on @ibizastardustradio before every show, and a spot on our weekly line-up poster."],
    ["💬", "Chat with your fans", "During your show you chat live with your listeners on our website."],
    ["🔔", "Your fans never miss a show", "Everyone who follows you gets a push message as soon as you go live."],
    ["💿", "All your past shows", "If you like, all your past shows play on your resident page (show archive: included in our two biggest residencies, otherwise an add-on)."],
  ];
  const MC1 = "Mission Control speaks your language: all of it is available in 40 languages. Yours is missing? Just tell us and we'll add it right away.";
  const MC2 = "And it's not just the menus. All chats and all communication happen in your native language, so you no longer need to speak English. You write in your own language, and everyone in the chat reads your message in theirs. As far as we know, we're the only platform that can do this.";
  const MC3 = "Everything is intuitive and in one place:";
  const LIST = ["Book your slots", "Upload your shows", "Upload to Mixcloud and SoundCloud", "Chat with residents and send a direct message to any resident",
    "See all residents and collaborate with them", "Gig offers from other residents", "Send in your own tracks for our daily rotation",
    "Try your luck every month in our Wheel of Fortune and win a free month of residency or many other prizes", "Send push messages to all our app users"];
  const li = t => `<tr><td valign="top" style="width:24px;padding:0 0 8px 0;font:600 15px/22px Helvetica,Arial,sans-serif;color:#fbbe48">✦</td><td style="padding:0 0 8px 0;font:400 15px/22px Helvetica,Arial,sans-serif;color:#e9e4dc">${t}</td></tr>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a">
<div style="display:none;max-height:0;overflow:hidden">72,000 followers, our 5th birthday in Ibiza, and a new home for our residents. Look around for 14 days.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0c0b0a"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#16130f;border:1px solid #3a2f1c;border-radius:20px">
  <tr><td align="center" style="padding:40px 32px 8px 32px">
    <img src="${S}img/logo-512.png" width="112" height="112" alt="Ibiza Stardust Radio" style="display:block;border:0;width:112px;height:112px;border-radius:56px;box-shadow:0 0 24px rgba(251,190,72,.45)">
  </td></tr>
  <tr><td align="center" style="padding:20px 32px 0 32px;font:300 30px/36px Helvetica,Arial,sans-serif;color:#ffffff">We miss you, ${n}</td></tr>
  ${P("A lot has happened since you were with us. Ibiza Stardust Radio now has over 72,000 followers on Instagram, and this summer we celebrated our 5th birthday in Ibiza with our 5th Resident Party. We'd love to have you back on board.")}
  ${H("Your new stage")}
  ${P("Our new website puts our residents in the spotlight:", "10px 36px 0 36px")}
  <tr><td style="padding:18px 40px 0 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    ${ROWS.map(r => row(...r)).join("\n    ")}
  </table></td></tr>
  ${H("Now all in one place: Mission Control")}
  ${P(MC1, "10px 36px 0 36px")}
  ${P(MC2)}
  ${P(MC3)}
  <tr><td style="padding:12px 40px 0 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    ${LIST.map(li).join("\n    ")}
  </table></td></tr>
  ${H("Try it for 14 days")}
  ${P("As a former resident, you're invited to look around Mission Control for 14 days, free and with no obligation.", "10px 36px 0 36px")}
  ${H("Want to come back?")}
  ${P("Rejoin as a resident right inside Mission Control and your login becomes your full Mission Control within a few minutes. You can now join anytime. Your residency starts the moment you join and always runs for a full month from that day.", "10px 36px 0 36px")}
  <tr><td align="center" style="padding:26px 32px 6px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#fbbe48" style="border-radius:99px">
      <a href="${L}" style="display:inline-block;padding:15px 34px;font:600 16px/20px Helvetica,Arial,sans-serif;color:#16130f;text-decoration:none;border-radius:99px">Open my preview</a>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:8px 32px 0 32px;font:400 13px/19px Helvetica,Arial,sans-serif;color:#8d857a">Choose a password and you're in. The button stays valid for 30 days, your 14 days start when you first open Mission Control.</td></tr>
  <tr><td style="padding:0 0 36px 0"></td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px;font:400 12px/18px Helvetica,Arial,sans-serif;color:#6b645b">
  Ibiza Stardust Radio · House, deep, afro and melodic from residents around the world<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:#8d857a">Instagram</a><br><br>
  You got this email because you were a resident on Ibiza Stardust Radio.<br>
  Don't want emails like this? Just reply with "unsubscribe".
</td></tr></table>
</td></tr></table></body></html>`;
  const text = `We miss you, ${name}!

A lot has happened since you were with us. Ibiza Stardust Radio now has over 72,000 followers on Instagram, and this summer we celebrated our 5th birthday in Ibiza with our 5th Resident Party. We'd love to have you back on board.

YOUR NEW STAGE
Our new website puts our residents in the spotlight:
${ROWS.map(([, t, x]) => `- ${t}: ${x}`).join("\n")}

NOW ALL IN ONE PLACE: MISSION CONTROL
${MC1}

${MC2}

${MC3}
${LIST.map(x => `- ${x}`).join("\n")}

TRY IT FOR 14 DAYS
As a former resident, you're invited to look around Mission Control for 14 days, free and with no obligation.

WANT TO COME BACK?
Rejoin as a resident right inside Mission Control and your login becomes your full Mission Control within a few minutes. You can now join anytime. Your residency starts the moment you join and always runs for a full month from that day.

Open your preview (choose a password and you're in; the link stays valid for 30 days, your 14 days start when you first open Mission Control):
${link}

Ibiza Stardust Radio
https://www.instagram.com/ibizastardustradio

You got this email because you were a resident on Ibiza Stardust Radio.
Don't want emails like this? Just reply with "unsubscribe".`;
  return { subject, html, text };
}
