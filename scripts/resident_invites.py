"""Resident invitation for accepted guest DJs, 3 days after ISR accepted their mix (runs in the calendar sync loop).

Every guest with an approvedAt older than 3 days (status approved, booked or done) and no residentInviteAt gets the
resident mail from portal/guest-mail.js (texts editable on the admin page, config/guestMail). Its button opens the guest's
own Mission Control, where invited guests (residentInviteAt set) find the "Become a Resident" button (resident/guest.js). Acceptances older than
30 days are skipped, one mail per e-mail address, so guests accepted long before this feature get nothing."""
import datetime as dt
from paypal_donations import FS, render, mail_lang, SITE, GUEST_FROM, retry_guest_from

def mc(g):
    """The guest's own Mission Control (logs in / makes the guest login with their key)."""
    key = g.get("supporterKey") or g.get("bookKey")
    return f"{SITE}resident/?guest={key}" if key else f"{SITE}resident/"


DELAY, MAX_AGE = dt.timedelta(days=3), dt.timedelta(days=30)


def run(s, project):
    fs = FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    cfg, sent = None, 0
    for st in ("approved", "booked", "done"):
        for gid, g in fs.query("guests", "status", st):
            if g.get("residentInviteAt") or g.get("test") or not g.get("email") or not g.get("approvedAt"):
                continue
            age = now - dt.datetime.fromisoformat(g["approvedAt"].replace("Z", "+00:00"))
            if age < DELAY or age > MAX_AGE:
                continue
            if any(x.get("residentInviteAt") for _, x in fs.query("guests", "email", g["email"])):
                fs.set(f"guests/{gid}", {"residentInviteAt": now})  # invited with another submission: no second mail
                continue
            cfg = cfg if cfg is not None else (fs.get("config/guestMail") or {})
            fs.set(f"guests/{gid}", {"residentInviteAt": now})  # mark first: never two invitations
            fs.add("mail", {**GUEST_FROM, "to": g["email"], "kind": "guest-resident-invite", "t": now,
                            "message": render("resident", cfg=cfg, name=g.get("name"), title=g.get("title"), site=SITE, mc=mc(g), lang=mail_lang(fs, g["email"]))})
            sent += 1
    retried = retry_guest_from(fs)
    return f"resident invites: {sent} sent, guest mails resent without info@ sender: {retried}"
