// Notices to Resident DJs about their membership, in the gold resident look (sent from ISR's resident address
// through the "Trigger Email" extension, like the other resident mails). Used by scripts/send_declined_notice.py.
import { render } from "./guest-mail.js";

// slots: ["Tuesday, December 15, 11 PM", …] in Ibiza time; deadline: "Saturday, December 12"
export function declinedMail({ name, slots, deadline, site }) {
  const list = slots.map(s => `- ${s}`).join("\n");
  return render(`Your Ibiza Stardust Radio residency: Patreon payment declined`,
    `Hi ${name},

we hope you're doing great! Thank you so much for being part of the Ibiza Stardust Radio family, we really love having you and your sets on air.

Just a quick heads-up: Patreon tells us that your last payment didn't go through. This happens all the time, usually an expired card or a small hiccup with the bank, so no worries at all.

We'd love to keep your upcoming shows (Ibiza time):

${list}

Could you take a quick look at your payment details on Patreon by ${deadline}? Once your membership is active again, everything stays exactly as it is. If we don't hear anything by then, we'd sadly have to free up these slots for other residents, and we'd really rather not.

If anything is unclear or you need a hand, just reply to this email. We're happy to help.

Big thanks and lots of love from Ibiza,
Ibiza Stardust Radio`,
    site, {}, "Residency", "A quick heads-up", {
      theme: "gold", footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio." });
}
