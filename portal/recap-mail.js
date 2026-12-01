// Emails sent through the "Trigger Email" Firebase extension (collection `mail`), same look as the welcome email:
// - recapMail: a guest DJ's reactions after their set, with the link to their public recap page
// - digestMail: a resident's daily "you have new messages" note
// Used by the admin page (manual send) and by scripts/send-recaps.mjs (automatic send). Plain module, no imports.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n0 = n => Number(n || 0).toLocaleString("en-GB");

function frame({ title, preheader, eyebrow, site, body, footer }) {
  const S = esc(site);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#0c0b0a">
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0c0b0a"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#16130f;border:1px solid #3a2f1c;border-radius:20px">
  <tr><td align="center" style="padding:40px 32px 8px 32px">
    <img src="${S}img/logo-512.png" width="96" height="96" alt="Ibiza Stardust Radio" style="display:block;border:0;width:96px;height:96px;border-radius:48px;box-shadow:0 0 24px rgba(251,190,72,.45)">
  </td></tr>
  <tr><td align="center" style="padding:20px 32px 0 32px;font:600 12px/16px Helvetica,Arial,sans-serif;letter-spacing:3px;text-transform:uppercase;color:#fbbe48">${esc(eyebrow)}</td></tr>
  ${body}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px;font:400 12px/18px Helvetica,Arial,sans-serif;color:#6b645b">
  Ibiza Stardust Radio · House, deep, afro and melodic from residents around the world<br>
  <a href="https://www.instagram.com/ibizastardustradio" style="color:#8d857a">Instagram</a> &nbsp;·&nbsp; <a href="${S}" style="color:#8d857a">Website</a><br><br>${footer}
</td></tr></table>
</td></tr></table></body></html>`;
}
const button = (href, label) => `<tr><td align="center" style="padding:28px 32px 6px 32px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#fbbe48" style="border-radius:99px">
      <a href="${esc(href)}" style="display:inline-block;padding:15px 34px;font:600 16px/20px Helvetica,Arial,sans-serif;color:#16130f;text-decoration:none;border-radius:99px">${esc(label)}</a>
    </td></tr></table></td></tr>`;
const stat = (num, label) => `<td align="center" width="33%" style="padding:0 6px"><div style="font:200 38px/44px Helvetica,Arial,sans-serif;color:#fbbe48">${n0(num)}</div><div style="font:400 12px/16px Helvetica,Arial,sans-serif;color:#8d857a;text-transform:uppercase;letter-spacing:1px">${esc(label)}</div></td>`;
const quote = q => `<tr><td style="padding:0 0 12px 0;font:300 15px/22px Helvetica,Arial,sans-serif;color:#e9e4dc"><i>“${esc(q.m)}”</i><br><span style="font-size:13px;color:#8d857a">${esc(q.n)}</span></td></tr>`;

// stats: {total, people, chat, ig}; top: up to 3 {n, m}
export function recapMail({ name, when, stats, top = [], link, site, days = 30 }) {
  const subject = stats.total
    ? `Your set on Ibiza Stardust Radio: ${n0(stats.total)} reaction${stats.total === 1 ? "" : "s"} ✨`
    : `Thanks for your set on Ibiza Stardust Radio ✨`;
  const body = `
  <tr><td align="center" style="padding:10px 32px 0 32px;font:300 30px/36px Helvetica,Arial,sans-serif;color:#ffffff">Thank you, ${esc(name)}</td></tr>
  <tr><td align="center" style="padding:14px 36px 0 36px;font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd">
    Your guest set on ${esc(when)} is done. Here is what our listeners said while you played, collected from the live chat on our website and from Instagram.
  </td></tr>
  <tr><td style="padding:28px 26px 4px 26px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    ${stat(stats.total, "reactions")}${stat(stats.people, "listeners")}${stat(stats.ig, "on Instagram")}
  </tr></table></td></tr>
  ${top.length ? `<tr><td style="padding:24px 40px 0 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #3a2f1c"><tr><td style="padding-top:20px"></td></tr>${top.map(quote).join("")}</table></td></tr>` : ""}
  ${button(link, "See all reactions")}
  <tr><td align="center" style="padding:8px 32px 0 32px;font:400 13px/19px Helvetica,Arial,sans-serif;color:#8d857a">Your recap page stays open for ${days} days. There is a story picture ready for you to post.</td></tr>
  <tr><td style="padding:30px 40px 36px 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#1f1a13;border:1px solid #3a2f1c;border-radius:14px"><tr><td style="padding:20px 22px;font:400 14px/22px Helvetica,Arial,sans-serif;color:#cfc8bd">
    <b style="color:#ffffff;font-weight:600">Residents keep every message, forever.</b><br>
    As an ISR resident you get your own inbox on our website with every reaction from every set, messages fans send from your own page, your profile on the site and trophies as your audience grows. Have a look at the bottom of your recap page.
  </td></tr></table></td></tr>`;
  const html = frame({ title: subject, preheader: `${n0(stats.total)} reactions to your set. See them all and grab your story picture.`, eyebrow: "Your guest set", site, body,
    footer: "You got this email because you played a guest set on Ibiza Stardust Radio." });
  const text = `Thank you, ${name}!

Your guest set on ${when} is done. Listeners left ${n0(stats.total)} reaction${stats.total === 1 ? "" : "s"} (${n0(stats.people)} listeners, ${n0(stats.ig)} on Instagram).
${top.map(q => `\n“${q.m}” (${q.n})`).join("")}

See all reactions and your story picture (open for ${days} days):
${link}

Residents keep every message forever in their own inbox on our website. Details are on your recap page.

Ibiza Stardust Radio
https://www.instagram.com/ibizastardustradio`;
  return { subject, html, text };
}

// count: new messages since the last digest; top: up to 3 {n, m}
export function digestMail({ name, count, top = [], site }) {
  const subject = `${n0(count)} new message${count === 1 ? "" : "s"} for you on Ibiza Stardust Radio`;
  const link = `${site}resident/#inbox`;
  const body = `
  <tr><td align="center" style="padding:10px 32px 0 32px;font:300 30px/36px Helvetica,Arial,sans-serif;color:#ffffff">Hi ${esc(name)}</td></tr>
  <tr><td align="center" style="padding:14px 36px 0 36px;font:400 16px/25px Helvetica,Arial,sans-serif;color:#cfc8bd">
    Listeners wrote you <b style="color:#fbbe48;font-weight:600">${n0(count)} new message${count === 1 ? "" : "s"}</b> since yesterday.
  </td></tr>
  ${top.length ? `<tr><td style="padding:24px 40px 0 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #3a2f1c"><tr><td style="padding-top:20px"></td></tr>${top.map(quote).join("")}</table></td></tr>` : ""}
  ${button(link, "Open your inbox")}
  <tr><td style="padding:0 0 32px 0"></td></tr>`;
  const html = frame({ title: subject, preheader: "Your listeners wrote to you.", eyebrow: "Your inbox", site, body,
    footer: "You get this at most once a day. Switch it off in your resident area under Inbox." });
  const text = `Hi ${name},

Listeners wrote you ${n0(count)} new message${count === 1 ? "" : "s"} since yesterday.
${top.map(q => `\n“${q.m}” (${q.n})`).join("")}

Open your inbox: ${link}

You get this at most once a day. Switch it off in your resident area under Inbox.`;
  return { subject, html, text };
}
