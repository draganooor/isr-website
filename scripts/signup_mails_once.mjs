// One-off (16.12.2026): mails for two self sign-ups, decided by Dragan.
import { render } from "../portal/guest-mail.js";
import { requestDeclineMail } from "../portal/access-mail.js";
const site = "https://ibizastardustradio.com/";
const simone = render(`Your login for ISR Mission Control`,
  `Hi Simone P,

thanks for creating a login for Ibiza Stardust Radio Mission Control. You already have a login for your resident page.

Please log in with italybaseone@gmail.com, the email address of your Patreon membership.

If you don't have a password for it yet, tap "Forgot password" on the login page and we'll send you a link to set one.

[go-button]`,
  site, { go: [`${site}resident/`, "Open Mission Control", true] }, "Mission Control", "You already have a login", {
    theme: "gold", noSite: true, footer: "You got this email because you created a login for ISR Mission Control." });
process.stdout.write(JSON.stringify({ simone, mnlo: requestDeclineMail({ name: "MNLO", site }) }));
