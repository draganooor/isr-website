// Notices to Resident DJs about their membership, in the gold resident look (sent from ISR's resident address
// through the "Trigger Email" extension, like the other resident mails). Used by scripts/send_declined_notice.py.
import { render } from "./guest-mail.js";

// missed: how many payments in a row failed (1 = "your last payment")
// slots: ["Tuesday, December 15, 11 PM", …] in Ibiza time; deadline: "Saturday, December 12"
export function declinedMail({ name, slots, deadline, site, missed = 1 }) {
  const what = missed > 1 ? `your last ${["", "", "two", "three", "four"][missed] || missed} payments didn't go through` : "your last payment didn't go through";
  const list = slots.map(s => `- ${s}`).join("\n");
  return render(`A quick note about your Ibiza Stardust Radio residency`,
    `Hi ${name},

Thank you for being a resident at Ibiza Stardust Radio, we really enjoy having your shows on air.

Patreon has let us know that ${what}. This is often just an expired card or a bank issue, so it's usually quick to fix.

You currently have these shows booked (Ibiza time):

${list}

Please check your payment details on Patreon by ${deadline}. Once your membership is active again, your shows stay as they are. If it isn't active by then, we'll need to release these slots for other residents.

If you have any questions, just reply to this email.

Best regards,
Ibiza Stardust Radio`,
    site, {}, "Residency", "A quick heads-up", {
      theme: "gold", footer: "You got this email because you are a Resident DJ of Ibiza Stardust Radio." });
}
