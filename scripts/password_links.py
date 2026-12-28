"""'Set your password' emails from ISR's own address (runs in the calendar sync loop, about once a minute).

On /resident the DJ types their email and taps "Set or reset your password" (or tries to create a login with an
email that already has one, e.g. a login ISR made before the launch). That leaves pwreq/{id} = {email, t}.
Here Firebase makes a one-hour reset code (nothing changes on the account until the DJ picks a new password), and the
gold resident mail with the link resident/?reset=<code> goes out through the "Trigger Email" extension, so it comes from
ISR's address instead of Firebase's. Nothing is sent for emails without a login, and at most one mail per email
every 10 minutes (kept in private/pw-<hash>, unreadable for everyone)."""
import datetime as dt, hashlib
from urllib.parse import urlparse, parse_qs
from paypal_donations import FS, render, SITE

GAP = dt.timedelta(minutes=10)


def run(s, project):
    fs = FS(s, project)
    r = s.get(f"{fs.base}/pwreq", params={"pageSize": 50}, timeout=30); r.raise_for_status()
    docs = r.json().get("documents", [])
    if not docs:
        return "password links: nothing new"
    now, sent = dt.datetime.now(dt.timezone.utc), 0
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    for d in docs:
        s.delete(f"https://firestore.googleapis.com/v1/{d['name']}", timeout=30)
        email = (d.get("fields", {}).get("email", {}).get("stringValue") or "").strip().lower()
        if not email or len(email) > 120:
            continue
        key = "private/pw-" + hashlib.sha256(email.encode()).hexdigest()[:32]
        last = (fs.get(key) or {}).get("t")
        if last and now - dt.datetime.fromisoformat(last.replace("Z", "+00:00")) < GAP:
            continue
        u = s.post(f"{idt}/accounts:lookup", json={"email": [email]}, timeout=30); u.raise_for_status()
        users = u.json().get("users") or []
        if not users or users[0].get("disabled"):
            continue
        o = s.post(f"{idt}/accounts:sendOobCode", json={"requestType": "PASSWORD_RESET", "email": email, "returnOobLink": True}, timeout=30)
        o.raise_for_status()
        code = parse_qs(urlparse(o.json()["oobLink"]).query).get("oobCode", [""])[0]
        if not code:
            continue
        acc = fs.query("access", "email", email)
        name = (acc[0][1].get("name") if acc else None) or users[0].get("displayName") or ""
        fs.set(key, {"t": now}, merge=False)
        fs.add("mail", {"to": email, "kind": "password", "t": now,
                        "message": render("password", name=name, link=f"{SITE}resident/?reset={code}", site=SITE, lang=next((a["lang"] for _, a in acc if a.get("lang")), "en"))})
        sent += 1
    return f"password links: {sent} sent"
