// Renders one of the emails from portal/guest-mail.js / portal/track-mail.js for the Python sync (same template as the admin page).
// usage: node scripts/render_mail.mjs supporter '{"cfg":{...},"name":"…","title":"…","site":"…","tier":"high"}'
import { guestMail, declineMail, supporterMail, residentMail } from "../portal/guest-mail.js";
import { trackAcceptMail, trackSoonMail } from "../portal/track-mail.js";
const [kind, json] = process.argv.slice(2);
const a = JSON.parse(json);
const make = { accept: guestMail, decline: declineMail, supporter: supporterMail, resident: residentMail, trackAccept: trackAcceptMail, trackSoon: trackSoonMail }[kind];
process.stdout.write(JSON.stringify(make(a.cfg, a)));
