"""Receipt email for new guest submissions (runs in the calendar sync loop, so it goes out within ~5 minutes).

Guests can't write to "mail" themselves (firestore.rules), so the sync does it: every guest with status "new" and no
receiptAt gets the receipt mail from portal/guest-mail.js (texts editable on the admin page, config/guestMail).
Only submissions from the last 2 days, so older ones from before this feature get nothing."""
import datetime as dt
from paypal_donations import FS, render, SITE


def run(s, project):
    fs = FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    cfg = None
    sent = 0
    for gid, g in fs.query("guests", "status", "new"):
        if g.get("receiptAt") or not g.get("email") or not g.get("t"):
            continue
        if dt.datetime.fromisoformat(g["t"].replace("Z", "+00:00")) < now - dt.timedelta(days=2):
            continue
        cfg = cfg if cfg is not None else (fs.get("config/guestMail") or {})
        fs.set(f"guests/{gid}", {"receiptAt": now})  # mark first: never two receipts, even if the mail write fails
        fs.add("mail", {"to": g["email"], "kind": "guest-receipt", "t": now,
                        "message": render("receipt", cfg=cfg, name=g.get("name"), title=g.get("title"), site=SITE)})
        sent += 1
    return f"guest receipts: {sent} sent"
