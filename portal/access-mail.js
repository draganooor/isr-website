// Emails of the resident self sign-up (resident/app.js, scripts/access_requests.py), gold resident design.
// Sent through the "Trigger Email" extension, so they come from ISR's own address, not from Firebase.
import { render } from "./guest-mail.js";

export function verifyMail({ name, link, site }) {
  return render(`Confirm your email for Ibiza Stardust Radio`,
    `Hi ${name},

thanks for creating your login for the ISR resident area. Please confirm that this is your email address:

[go-button]

The button works once. After that we link your login to your resident page and you get one more email when it's ready.`,
    site, { go: [link, "Confirm my email", true] }, "Resident area", "One quick step", {
      theme: "gold", footer: "You got this email because someone created a login for the ISR resident area with this address. Not you? Just ignore it." });
}

export function requestDeclineMail({ name, site }) {
  return render(`Your login for the ISR resident area`,
    `Hi ${name},

thanks for creating a login for the Ibiza Stardust Radio resident area. We couldn't link it to a resident page yet.

If you're one of our residents, just send us a short message on Instagram and we'll sort it out together.

[ig-button]`,
    site, { ig: ["https://www.instagram.com/ibizastardustradio", "Message us on Instagram", true] }, "Resident area", "We couldn't link your login", {
      theme: "gold", footer: "You got this email because you created a login for the ISR resident area." });
}
