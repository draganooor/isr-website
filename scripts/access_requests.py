"""Self sign-up of residents (runs in the calendar sync loop).

A DJ creates a login on /resident with any email and picks their resident page. That leaves requests/{uid} with status
"pending". First the DJ gets a confirmation link from ISR's own address (gold resident mail, portal/access-mail.js):
opening it leaves verify/{token}, and the token kept in private/access-{uid} marks the request as verified.
Then each confirmed request is checked once against Patreon:

- the resident page is on the website, nobody else has a login for it yet, and the confirmed email is the email of the
  active Patreon membership that belongs to that page (same matching as sync_patreon.py: patreon-map.json or the name)
  → the login is linked to the page right away (access/{uid}) and the DJ gets the welcome email.
- the DJ already has a login under another email (Dragan 18./19./24.12.2026: one login per DJ, never a second one): when
  the calendar shows that the new email made resident bookings under the same DJ name and that login belongs to a paying
  patron, the existing login moves to the new email, the double sign-up is deleted and a "set your password" mail goes out.
- nobody we know (no page, no Patreon membership now or before, no booking): declined with the short friendly mail.
- anything else → stays pending with a note in "check"; ISR gets one email and decides on the admin page (Residents tab),
  which shows only these cases openly and says what to do (admin/app.js).

Needs the repository secret PATREON_TOKEN (already used by the Patreon sync). Without it every request goes to ISR."""
import datetime as dt, json, os, re, secrets, time
from paypal_donations import FS, render, mail_lang, SITE
import sync_patreon

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_cache = {"t": 0, "members": None}


CHECK_V = 2  # raise it when decide() learns something new: open requests are then checked once more


def all_members():
    """All Patreon members, former ones included, fetched at most every 10 minutes."""
    tok = os.environ.get("PATREON_TOKEN")
    if not tok:
        return None
    if _cache["members"] is None or time.time() - _cache["t"] > 600:
        _cache["members"] = sync_patreon.members(tok)
        _cache["t"] = time.time()
    return _cache["members"]


def booked_names(s, email):
    """{name key: number of different days} of the resident slots already aired that were booked with this email."""
    from urllib.parse import quote
    from sync_calendar import CAL
    now = dt.datetime.now(dt.timezone.utc)
    r = s.get(f"https://www.googleapis.com/calendar/v3/calendars/{quote(CAL)}/events",
              params={"q": email, "singleEvents": "true", "maxResults": 250, "orderBy": "startTime",
                      "timeMin": (now - dt.timedelta(days=1100)).isoformat(), "timeMax": now.isoformat()}, timeout=30)
    r.raise_for_status()
    days = {}
    for e in r.json().get("items", []):
        d = e.get("description") or ""
        g = re.search(r"Guest\s*•[^(\n]*\(([^)\s]+@[^)\s]+)\)", d)
        n = re.search(r"DJ Name\s*\n\s*([^\n]+)", d)
        if g and n and re.search(r"Event\s*•\s*resident", d, re.I) and g.group(1).strip().lower() == email.strip().lower():
            days.setdefault(sync_patreon.nkey(n.group(1)), set()).add((e["start"].get("dateTime") or e["start"].get("date"))[:10])
    return {k: len(v) for k, v in days.items() if len(k) >= 3}


def own_login(req, booked, logins, ms):
    """The one login (uid, access) this DJ already has under another email, or None if that isn't certain: at least two
    aired resident slots booked with the new email under the DJ name of that login, which belongs to a paying patron."""
    paying = {m["id"] for m in ms if sync_patreon.paying(m)}
    names = {k for k, n in booked.items() if n >= 2}
    hit = [(u, a) for u, a in logins if sync_patreon.nkey(a.get("name")) in names and a.get("pid") in paying
           and not a.get("disabled") and a.get("role") in (None, "", "resident") and not a.get("test")]
    if len(hit) != 1 or len(names) != 1:
        return None
    a = hit[0][1]
    same = a.get("slug") == req.get("slug") or sync_patreon.nkey(a.get("name")) == sync_patreon.nkey(req.get("name"))
    return hit[0] if same else None


def stranger(req, booked, logins, ms):
    """Nobody we know: the name and the email appear in no Patreon membership (former ones too), login or resident booking."""
    k, mail = sync_patreon.nkey(req.get("name")), mail_key(req.get("email"))
    return not (booked or any(mail_key(m["email"]) == mail or k in map(sync_patreon.nkey, m["names"]) for m in ms)
                or any(mail_key(a.get("email")) == mail or sync_patreon.nkey(a.get("name")) == k for _, a in logins))


def move_login(fs, s, project, uid, req, old_uid, old, now):
    """The DJ's login moves to the email of the new sign-up; the new sign-up goes. Safe to repeat if it stops halfway."""
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    mail = req["email"].strip().lower()
    d = s.post(f"{idt}/accounts:delete", json={"localId": uid}, timeout=30)
    if not d.ok and "USER_NOT_FOUND" not in d.text:
        d.raise_for_status()
    s.post(f"{idt}/accounts:update", json={"localId": old_uid, "email": mail, "emailVerified": True}, timeout=30).raise_for_status()
    # emailBy "admin": patreon_logins.py doesn't move it back to the Patreon email
    fs.set(f"access/{old_uid}", {"email": mail, "emailBy": "admin"})
    from activity_log import log
    log(fs, "account", "Login auf neue E-Mail umgestellt (Doppel-Anmeldung, per Kalender-Buchungen eindeutig)",
        uid=old_uid, slug=old.get("slug"), name=old.get("name"), ref=f"access/{old_uid}")
    fs.add("pwreq", {"email": mail, "t": now})  # password_links.py sends the "set your password" mail
    fs.s.delete(f"{fs.base}/requests/{uid}", timeout=30).raise_for_status()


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
    m = patron_for(r, [m for m in ms if m["status"] == "active_patron"], manual)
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


def access_list(fs):
    out, token = [], None
    while True:
        r = fs.s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            out.append((d["name"].rsplit("/", 1)[1], {k: v.get("stringValue", v.get("booleanValue")) for k, v in d.get("fields", {}).items()}))
        token = j.get("nextPageToken")
        if not token:
            return out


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
    todo = [(uid, q) for uid, q in pending if q.get("verified") and (not q.get("checkedAt") or (q.get("checkV") or 0) < CHECK_V)]
    if not todo:
        return f"access requests: {sent} confirmation links sent, {done} confirmed" if sent or done else "access requests: nothing new"
    res = {r["slug"]: r for r in json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))}
    mp = os.path.join(ROOT, "patreon-map.json")
    manual = json.load(open(mp)) if os.path.exists(mp) else {}
    try:
        ms = all_members()
    except Exception as e:
        print("patreon lookup failed:", e)
        ms = None
    linked = asked = moved = declined = 0
    logins = None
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
                            "message": render("welcome", name=r["name"], link=SITE + "resident/", site=SITE, self=True, lang=mail_lang(fs, q["email"]))})
            linked += 1
            continue
        if ms is not None:
            try:
                if logins is None:
                    logins = access_list(fs)
                booked = booked_names(s, q["email"])
                own = own_login(q, booked, logins, ms)
                if own:
                    move_login(fs, s, project, uid, q, *own, now)
                    moved += 1
                    continue
                if why == "unknown-page" and stranger(q, booked, logins, ms):
                    fs.set(f"requests/{uid}", {"status": "declined", "check": "stranger", "checkedAt": now, "doneAt": now})
                    fs.add("mail", {"to": q["email"], "kind": "access-declined", "t": now,
                                    "message": render("access-declined", name=q.get("name"), site=SITE)})
                    declined += 1
                    continue
            except Exception as e:  # not certain: try again next round
                print("access request check failed:", type(e).__name__)
                continue
        if why == "no-patreon":  # try again in the next round, ISR still sees the request
            fs.set(f"requests/{uid}", {"check": why})
        else:
            fs.set(f"requests/{uid}", {"check": why, "checkedAt": now, "checkV": CHECK_V})
        if not q.get("notifiedAt"):
            to_admins = admins(fs) if to_admins is None else to_admins
            for a in to_admins:
                fs.add("mail", {"to": a, "kind": "access-request", "t": now, "message": admin_mail(q, why)})
            fs.set(f"requests/{uid}", {"notifiedAt": now})
        asked += 1
    return f"access requests: {linked} linked via Patreon, {moved} logins moved, {declined} declined, {asked} waiting for ISR"
