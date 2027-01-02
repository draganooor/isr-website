// Makes one of ISR's mails for the Python scripts (paypal_donations.render), same templates as the admin page (portal/mails.js).
// usage: node scripts/render_mail.mjs supporter '{"cfg":{...},"name":"…","title":"…","site":"…","tier":"high","lang":"de"}'
// "-" instead of the JSON reads it from standard input. "webId": the web version is stored already (announcements).
import { readFileSync } from "node:fs";
import { makeMail } from "../portal/mails.js?v=18";
import { photoMail } from "../portal/notice-mail.js?v=7";
import { previewMail } from "../portal/preview-mail.js";
const [kind, json] = process.argv.slice(2);
const { webId, ...a } = JSON.parse(json === "-" ? readFileSync(0, "utf8") : json);
// the preview invitation has its own web version (mail/invite/)
process.stdout.write(JSON.stringify(kind === "preview" ? previewMail(a) : kind === "photo" ? photoMail(a) : await makeMail(kind, a, webId)));
