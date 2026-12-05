// Notices to Resident DJs about their membership, in the gold resident look (sent from ISR's resident address
// through the "Trigger Email" extension, like the other resident mails). Used by scripts/send_declined_notice.py.
import { render } from "./guest-mail.js";

// slots: ["Tuesday, December 15, 11 PM", …] in Ibiza time; deadline: "Saturday, December 12"
export function declinedMail({ name, slots, deadline, site }) {
  const list = slots.map(s => `- ${s}`).join("\n");
  return render(`Your Ibiza Stardust Radio residency: Patreon payment declined`,
    `Hi ${name},

we noticed that your last Patreon payment for your Ibiza Stardust Radio residency was declined, and your membership is currently no longer active.

You still have these resident slots booked (Ibiza time):

${list}

Please update your payment method on Patreon or renew your membership by ${deadline}. If your membership is not active again by then, we will unfortunately have to remove all of these slots so other residents can use them.

If you have any questions or something went wrong on Patreon's side, just reply to this email.

Thanks and best wishes,
Dragan
Ibiza Stardust Radio`,
    site, {}, "Residency", "Payment declined", {
      theme: "gold", footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio." });
}
