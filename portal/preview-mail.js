// Invitation for former residents to a 14-day preview of Mission Control (Dragan 19.12.2026, scripts/preview_invites.py).
// Rebuilt 25.12.2026 (Dragan): first how far ISR has come, then the new website as the residents' stage, then Mission Control.
// In the DJ's language (Dragan 25.12.2026): texts in portal/preview-mail-i18n.js (40 languages, written by Claude, fixed in
// code), English for anything missing. On top a link to the web version (mail/invite/), where any language can be picked.
// Sent from info@ (former residents, Dragan 14.12.2026). Same look as the welcome mail (portal/welcome-mail.js).
// The button opens resident/?invite=<token>: the DJ picks a password, then sees Mission Control in preview mode.
import { TR } from "./preview-mail-i18n.js";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const EN = {
 "subject": "{name}, a lot has happened at Ibiza Stardust Radio ✨",
 "pre": "72,000 followers, our 5th Resident Party in Ibiza and a new home for our residents. Look around for 14 days.",
 "other": "Read this email in another language",
 "hello": "We miss you, {name}",
 "intro": "A lot has happened since you were with us. Ibiza Stardust Radio now has over 72,000 followers on Instagram, and this summer we threw our 5th Resident Party in Ibiza, five years in a row. We'd love to have you back on board.",
 "stage_h": "Your new stage",
 "stage_p": "Our new website puts our residents in the spotlight:",
 "r1t": "Your set, your spotlight",
 "r1x": "When your show is on air, you're the star: your photo appears big on our homepage, and soon in our new apps too, with your bio and all your social links right below.",
 "r2t": "Your next shows, one click away",
 "r2x": "While your show is on air, listeners also see all your upcoming booked shows and add them to their calendar with one click.",
 "r3t": "Every show promoted",
 "r3x": "An Instagram collab poster on @ibizastardustradio before every show, and a spot on our weekly line-up poster.",
 "r4t": "Chat with your fans",
 "r4x": "During your show you chat live with your listeners on our website.",
 "r5t": "Your fans never miss a show",
 "r5x": "Everyone who follows you gets a push message as soon as you go live.",
 "r6t": "All your past shows",
 "r6x": "If you like, all your past shows play on your resident page (show archive: included in our two biggest residencies, otherwise an add-on).",
 "mc_h": "Now all in one place: Mission Control",
 "mc1": "Mission Control speaks your language: all of it is available in 40 languages. Yours is missing? Just tell us and we'll add it right away.",
 "mc2": "And it's not just the menus. All chats and all communication happen in your native language, so you no longer need to speak English. You write in your own language, and everyone in the chat reads your message in theirs. As far as we know, we're the only platform that can do this.",
 "mc3": "Everything is intuitive and in one place:",
 "l1": "Book your slots",
 "l2": "Upload your shows",
 "l3": "Upload to Mixcloud and SoundCloud",
 "l4": "Chat with residents and send a direct message to any resident",
 "l5": "See all residents and collaborate with them",
 "l6": "Gig offers from other residents",
 "l7": "Send in your own tracks for our daily rotation",
 "l8": "Try your luck every month in our Wheel of Fortune and win a free month of residency or many other prizes",
 "l9": "Send push messages to all our app users",
 "try_h": "Try it for 14 days",
 "try_p": "As a former resident, you're invited to look around Mission Control for 14 days, free and with no obligation.",
 "back_h": "Want to come back?",
 "back_p": "Rejoin as a resident right inside Mission Control and your login becomes your full Mission Control within a few minutes. You can now join anytime. Your residency starts the moment you join and always runs for a full month from that day.",
 "btn": "Open my preview",
 "btn_note": "Choose a password and you're in. The button stays valid for 30 days, your 14 days start when you first open Mission Control.",
 "tag": "House, deep, afro and melodic from residents around the world",
 "why": "You got this email because you were a resident on Ibiza Stardust Radio.",
 "unsub": "Don't want emails like this? Just reply with \"unsubscribe\".",
 "unsub_link": "Unsubscribe"
};
const RTL = ["ar", "he"];

// web: the page mail/invite/ shows the same mail (web = true: no "read in another language" line)
export function previewMail({ name, link, site, lang = "en", web = false, token = "" }) {
  const T = { ...EN, ...(TR[lang] || {}) };
  const tx = k => esc(T[k]);
  const n = esc(name), L = esc(link), S = esc(site), dir = RTL.includes(lang) ? "rtl" : "ltr", al = dir === "rtl" ? "right" : "left";
  const subject = T.subject.replace("{name}", name);
  // one-click unsubscribe (Dragan 28.12.2026): mail/unsubscribe/?t=<invite token> notes the opt-out (Firestore unsub/{token})
  const unsub = token ? `${site}mail/unsubscribe/?t=${encodeURIComponent(token)}&lang=${encodeURIComponent(lang)}` : "";
  const other = `${site}mail/invite/?lang=${encodeURIComponent(lang)}&n=${encodeURIComponent(name)}${token ? "&t=" + encodeURIComponent(token) : ""}`;
  const P = (t, pad = "16px 36px 0 36px") => `<tr><td style="padding:${pad};font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd;text-align:${al}">${t}</td></tr>`;
  const H = t => `<tr><td style="padding:30px 36px 0 36px;font:600 12px/16px Helvetica,Arial,sans-serif;letter-spacing:${dir === "rtl" ? 0 : 3}px;text-transform:uppercase;color:#fbbe48;text-align:${al}">${t}</td></tr>`;
  const row = (icon, title, text) => `<tr><td style="padding:0 0 16px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0" dir="${dir}"><tr>
    <td valign="top" style="width:40px;font-size:22px;line-height:28px">${icon}</td>
    <td valign="top" style="font:400 15px/22px Helvetica,Arial,sans-serif;color:#e9e4dc;text-align:${al}"><b style="color:#ffffff;font-weight:600">${title}</b><br>${text}</td></tr></table></td></tr>`;
  const ROWS = [["🎧", 1], ["📅", 2], ["📣", 3], ["💬", 4], ["🔔", 5], ["💿", 6]].map(([i, k]) => [i, tx(`r${k}t`), tx(`r${k}x`)]);
  const LIST = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => tx(`l${k}`));
  const li = t => `<tr><td valign="top" style="width:24px;padding:0 0 8px 0;font:600 15px/22px Helvetica,Arial,sans-serif;color:#fbbe48">✦</td><td style="padding:0 0 8px 0;font:400 15px/22px Helvetica,Arial,sans-serif;color:#e9e4dc;text-align:${al}">${t}</td></tr>`;
  const html = `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a">
<div style="display:none;max-height:0;overflow:hidden">${tx("pre")}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0c0b0a"><tr><td align="center" style="padding:${web ? 16 : 20}px 16px 32px 16px">
${web ? "" : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:0 0 14px 0;font:400 13px/18px Helvetica,Arial,sans-serif"><a href="${esc(other)}" dir="ltr" style="color:#fbbe48;text-decoration:underline">🌐 ${esc(EN.other)}</a></td></tr></table>`}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="max-width:560px;background:#16130f;border:1px solid #3a2f1c;border-radius:20px">
  <tr><td align="center" style="padding:40px 32px 8px 32px">
    <img src="${S}img/logo-512.png" width="112" height="112" alt="Ibiza Stardust Radio" style="display:block;border:0;width:112px;height:112px;border-radius:56px;box-shadow:0 0 24px rgba(251,190,72,.45)">
  </td></tr>
  <tr><td align="center" style="padding:20px 32px 0 32px;font:300 30px/36px Helvetica,Arial,sans-serif;color:#ffffff">${tx("hello").replace("{name}", n)}</td></tr>
  ${P(tx("intro"))}
  ${H(tx("stage_h"))}
  ${P(tx("stage_p"), "10px 36px 0 36px")}
  <tr><td style="padding:18px 40px 0 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    ${ROWS.map(r => row(...r)).join("\n    ")}
  </table></td></tr>
  ${H(tx("mc_h"))}
  ${P(tx("mc1"), "10px 36px 0 36px")}
  ${P(tx("mc2"))}
  ${P(tx("mc3"))}
  <tr><td style="padding:12px 40px 0 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}">
    ${LIST.map(li).join("\n    ")}
  </table></td></tr>
  ${H(tx("try_h"))}
  ${P(tx("try_p"), "10px 36px 0 36px")}
  ${H(tx("back_h"))}
  ${P(tx("back_p"), "10px 36px 0 36px")}
  <tr><td align="center" style="padding:26px 32px 6px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#fbbe48" style="border-radius:99px">
      <a href="${L}" style="display:inline-block;padding:15px 34px;font:600 16px/20px Helvetica,Arial,sans-serif;color:#16130f;text-decoration:none;border-radius:99px">${tx("btn")}</a>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:8px 32px 0 32px;font:400 13px/19px Helvetica,Arial,sans-serif;color:#8d857a">${tx("btn_note")}</td></tr>
  <tr><td style="padding:0 0 36px 0"></td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px;font:400 12px/18px Helvetica,Arial,sans-serif;color:#6b645b">
  Ibiza Stardust Radio · ${tx("tag")}<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:#8d857a">Instagram</a><br><br>
  ${tx("why")}<br>
  ${tx("unsub")}${unsub ? ` <a href="${esc(unsub)}" style="color:#8d857a;text-decoration:underline">${tx("unsub_link")}</a>` : ""}
</td></tr></table>
</td></tr></table></body></html>`;
  const text = `${EN.other}: ${other}

${T.hello.replace("{name}", name)}!

${T.intro}

${T.stage_h.toUpperCase()}
${T.stage_p}
${[1, 2, 3, 4, 5, 6].map(k => `- ${T[`r${k}t`]}: ${T[`r${k}x`]}`).join("\n")}

${T.mc_h.toUpperCase()}
${T.mc1}

${T.mc2}

${T.mc3}
${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `- ${T[`l${k}`]}`).join("\n")}

${T.try_h.toUpperCase()}
${T.try_p}

${T.back_h.toUpperCase()}
${T.back_p}

${T.btn}: ${link}
(${T.btn_note})

Ibiza Stardust Radio
https://www.instagram.com/ibizastardustradio

${T.why}
${T.unsub}${unsub ? "\n" + T.unsub_link + ": " + unsub : ""}`;
  return { subject, html, text, ...(unsub ? { unsub } : {}) };
}
