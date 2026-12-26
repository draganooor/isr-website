// Emails of the resident self sign-up (resident/app.js, scripts/access_requests.py), gold resident design.
// Sent through the "Trigger Email" extension, so they come from ISR's own address, not from Firebase.
import { render } from "./guest-mail.js?v=2";

export function verifyMail({ name, link, site, lang, other }) {
  return render(`Confirm your email for Ibiza Stardust Radio`,
    `Hi {name},

thanks for creating your login for ISR Mission Control. Please confirm that this is your email address:

[go-button]

The button works once. After that we link your login to your resident page and you get one more email when it's ready.`,
    site, { go: [link, "Confirm my email", true] }, "Mission Control", "One quick step", {
      theme: "gold", noSite: true, footer: "You got this email because someone created a login for ISR Mission Control with this address. Not you? Just ignore it.", vars: { name }, lang, other });
}

export function requestDeclineMail({ name, site, lang, other }) {
  return render(`Your login for ISR Mission Control`,
    `Hi {name},

thanks for creating a login for Ibiza Stardust Radio Mission Control. We couldn't link it to a resident page yet.

If you're one of our residents, just send us a short message on Instagram and we'll sort it out together.

[ig-button]

Not a resident yet? You can send us a guest mix here: https://ibizastardustradio.com/guest/`,
    site, { ig: ["https://www.instagram.com/ibizastardustradio", "Message us on Instagram", true] }, "Mission Control", "We couldn't link your login", {
      theme: "gold", noSite: true, footer: "You got this email because you created a login for ISR Mission Control.", vars: { name }, lang, other });
}

// One-time invitation for every active resident to create their login (scripts/invite_residents.py).
export function inviteMail({ name, site }) {
  return render(`${name}, your Mission Control at Ibiza Stardust Radio is ready`,
    `Hi ${name},

our new website is almost ready, and before it goes live we'd love you to be part of it from day one. Every resident now gets their own Mission Control: book your slots, upload your shows and tracks, read your chats, and keep your page on the new website up to date yourself.

Creating your login takes two minutes:

1. Open Mission Control with the button below and tap "Create your login".
2. Use the same email address as your Patreon membership. Then we recognise you right away and your access is ready within minutes.
3. Pick your resident page, choose a password and confirm your email.

[go-button]

One small favour: the new website isn't officially public yet, so please keep the link to yourself for now. We'll announce it together soon.

See you on air!`,
    site, { go: [`${site}resident/`, "Create your login", true] }, "Mission Control", "Your new Mission Control", {
      theme: "gold", noSite: true, footer: "You got this email because you're a resident of Ibiza Stardust Radio." });
}

// "Set your password" link (scripts/password_links.py), also for the logins ISR made for residents before the launch.
export function passwordMail({ name, link, site, lang, other }) {
  return render(`Set your password for ISR Mission Control`,
    `${name ? "Hi {name}," : "Hi,"}

here's your link to set your password for Ibiza Stardust Radio Mission Control:

[go-button]

The button works once, for one hour. After that you log in with this email address and your new password.`,
    site, { go: [link, "Set my password", true] }, "Mission Control", "Set your password", {
      theme: "gold", noSite: true, footer: "You got this email because someone asked for a password link for this address in ISR Mission Control. Not you? Just ignore it, nothing changes.", vars: { name }, lang, other });
}
