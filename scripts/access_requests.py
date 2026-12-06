"""Self sign-up of residents (runs in the calendar sync loop).

A DJ creates a login on /resident with any email and picks their resident page. That leaves requests/{uid} with status
"pending". First the DJ gets a confirmation link from ISR's own address (gold resident mail, portal/access-mail.js):
opening it leaves verify/{token}, and the token kept in private/access-{uid} marks the request as verified.
Then each confirmed request is checked once against Patreon:

- the resident page is on the website, nobody else has a login for it yet, and the confirmed email is the email of the
  active Patreon membership that belongs to that page (same matching as sync_patreon.py: patreon-map.json or the name)
  → the login is linked to the page right away (access/{uid}) and the DJ gets the welcome email.
- anything else → stays pending with a note in "check"; ISR gets one email and confirms it with one tap on the admin
  page (Residents tab).

Needs the repository secret PATREON_TOKEN (already used by the Patreon sync). Without it every request goes to ISR."""
import datetime as dt, json, os, secrets, time
from paypal_donations import FS, render, SITE
import sync_patreon

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_cache = {"t": 0, "members": None}


def members():
    """Active Patreon members, fetched at most every 10 minutes."""
    tok = os.environ.get("PATREON_TOKEN")
    if not tok:
        return None
    if _cache["members"] is None or time.time() - _cache["t"] > 600:
        _cache["members"] = [m for m in sync_patreon.members(tok) if m["status"] == "active_patron"]
        _cache["t"] = time.time()
    return _cache["members"]


def mail_key(e):
    """Same mailbox → same key (Gmail ignores dots and +labels)."""
    e = (e or "").strip().lower()
    if "@" not in e:
        return e
    user, dom = e.rsplit("@", 1)
    if dom in ("gmail.com", "googlemail.com"):
        user, dom = user.split("+", 1)[0].replace(".", ""), "gmail.com"
    return f"{user}@{dom}"


def patron_for(r, ms, manual):
    """The active Patreon membership that belongs to resident r, or None."""
    mid = manual.get(r["slug"])
    if mid:
        return next((m for m in ms if m["id"] == mid), None)
    want = {sync_patreon.nkey(r["name"]), sync_patreon.nkey(r["slug"])}
    for m in ms:
        if any(len(k) >= 3 and k in want for k in map(sync_patreon.nkey, m["names"])):
            return m
    return None


def decide(req, res, ms, manual, taken):
    """("ok", resident) to link the login now, or (reason, resident) to leave it for ISR."""
    r = res.get(req.get("slug"))
    if not req.get("known") or not r:
        return "unknown-page", r
    if req.get("slug") in taken:
        return "taken", r
    if ms is None:
        return "no-patreon", r
    m = patron_for(r, ms, manual)
    if not m:
        return "no-patron", r
    if not m["email"] or mail_key(m["email"]) != mail_key(req.get("email")):
        return "other-email", r
    return "ok", r


def admin_mail(req, why):
    reason = {"unknown-page": "Der Name steht nicht als Resident auf der Website.",
              "taken": "Für diese Resident-Seite gibt es schon einen Login.",
              "no-patreon": "Patreon konnte gerade nicht geprüft werden.",
              "no-patron": "Keine aktive Patreon-Mitgliedschaft für diesen Resident gefunden.",
              "other-email": "Die Patreon-Mitgliedschaft läuft über eine andere E-Mail."}.get(why, why)
    link = SITE + "admin/"
    subject = f"Neue Resident-Anmeldung: {req.get('name')}"
    text = (f"{req.get('name')} ({req.get('email')}) möchte in den Resident-Bereich.\n\n{reason}\n\n"
            f"Freischalten oder ablehnen: {link} → Residents")
    esc = lambda s: str(s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    html = (f'<div style="font:15px/22px Helvetica,Arial,sans-serif;color:#222"><p><b>{esc(req.get("name"))}</b> '
            f'({esc(req.get("email"))}) möchte in den Resident-Bereich.</p><p>{esc(reason)}</p>'
            f'<p><a href="{link}" style="color:#b07a10">Im Admin-Bereich freischalten oder ablehnen</a> (Tab Residents)</p></div>')
    return {"subject": subject, "text": text, "html": html}


def admins(fs):
    r = fs.s.get(f"{fs.base}/admins", params={"pageSize": 50}, timeout=30)
    r.raise_for_status()
    return [d["name"].rsplit("/", 1)[1] for d in r.json().get("documents", [])]


def confirm(fs, pending, now):
    """Send the confirmation link to new requests (again when the DJ asks), and mark the ones whose link was opened."""
    sent = done = 0
    for uid, q in pending:
        if q.get("verified"):
            continue
        priv = fs.get(f"private/access-{uid}") or {}
        tok = priv.get("token")
        if tok and fs.get(f"verify/{tok}") is not None:
            fs.set(f"requests/{uid}", {"verified": True, "verifiedAt": now})
            fs.s.delete(f"{fs.base}/verify/{tok}", timeout=30)
            fs.s.delete(f"{fs.base}/private/access-{uid}", timeout=30)
            q["verified"] = True
            done += 1
            continue
        if tok and not q.get("resend"):
            continue
        tok = secrets.token_hex(24)
        fs.set(f"private/access-{uid}", {"token": tok, "t": now})
        fs.add("mail", {"to": q["email"], "kind": "verify", "t": now,
                        "message": render("verify", name=q.get("name"), link=f"{SITE}resident/?verify={tok}", site=SITE)})
        fs.set(f"requests/{uid}", {"verifySentAt": now, "resend": False})
        sent += 1
    return sent, done


def run(s, project):
    fs = FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    pending = fs.query("requests", "status", "pending")
    sent, done = confirm(fs, pending, now)
    todo = [(uid, q) for uid, q in pending if q.get("verified") and not q.get("checkedAt")]
    if not todo:
        return f"access requests: {sent} confirmation links sent, {done} confirmed" if sent or done else "access requests: nothing new"
    res = {r["slug"]: r for r in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))}
    mp = os.path.join(ROOT, "patreon-map.json")
    manual = json.load(open(mp)) if os.path.exists(mp) else {}
    try:
        ms = members()
    except Exception as e:
        print("patreon lookup failed:", e)
        ms = None
    linked = asked = 0
    to_admins = None
    for uid, q in todo:
        if fs.get(f"access/{uid}"):  # already linked by hand meanwhile
            fs.set(f"requests/{uid}", {"status": "approved", "checkedAt": now})
            continue
        taken = {a.get("slug") for _, a in fs.query("access", "slug", q.get("slug")) if not a.get("disabled")}
        why, r = decide(q, res, ms, manual, taken)
        if why == "ok":
            fs.set(f"access/{uid}", {"slug": r["slug"], "name": r["name"], "email": q["email"], "isNew": False,
                                     "disabled": False, "via": "patreon", "t": now})
            fs.set(f"requests/{uid}", {"status": "approved", "check": "patreon", "checkedAt": now})
            fs.add("mail", {"to": q["email"], "kind": "welcome", "t": now,
                            "message": render("welcome", name=r["name"], link=SITE + "resident/", site=SITE, self=True)})
            linked += 1
            continue
        if why == "no-patreon":  # try again in the next round, ISR still sees the request
            fs.set(f"requests/{uid}", {"check": why})
        else:
            fs.set(f"requests/{uid}", {"check": why, "checkedAt": now})
        if not q.get("notifiedAt"):
            to_admins = admins(fs) if to_admins is None else to_admins
            for a in to_admins:
                fs.add("mail", {"to": a, "kind": "access-request", "t": now, "message": admin_mail(q, why)})
            fs.set(f"requests/{uid}", {"notifiedAt": now})
        asked += 1
    return f"access requests: {linked} linked via Patreon, {asked} waiting for ISR"
