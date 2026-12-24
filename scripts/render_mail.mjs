// Renders one of the emails from portal/guest-mail.js / portal/track-mail.js for the Python sync (same template as the admin page).
// usage: node scripts/render_mail.mjs supporter '{"cfg":{...},"name":"…","title":"…","site":"…","tier":"high"}'
import { guestMail, declineMail, supporterMail, residentMail, bookedMail, reminderMail } from "../portal/guest-mail.js";
import { trackAcceptMail } from "../portal/track-mail.js";
import { welcomeMail } from "../portal/welcome-mail.js";
import { verifyMail, passwordMail, requestDeclineMail } from "../portal/access-mail.js";
import { declinedMail, photoMail } from "../portal/notice-mail.js";
import { photoStandardMail } from "../portal/photo-standard-mail.js";
import { previewMail } from "../portal/preview-mail.js";
const [kind, json] = process.argv.slice(2);
const a = JSON.parse(json);
const make = { accept: guestMail, decline: declineMail, supporter: supporterMail, resident: residentMail, booked: bookedMail, reminder: reminderMail, trackAccept: trackAcceptMail }[kind];
process.stdout.write(JSON.stringify(kind === "welcome" ? welcomeMail(a) : kind === "verify" ? verifyMail(a) : kind === "access-declined" ? requestDeclineMail(a) : kind === "password" ? passwordMail(a) : kind === "declined" ? declinedMail(a) : kind === "photo" ? photoMail(a) : kind === "photo2" ? photoStandardMail(a) : kind === "preview" ? previewMail(a) : make(a.cfg, a)));
