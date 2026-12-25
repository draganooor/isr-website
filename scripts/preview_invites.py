"""Preview of Mission Control for former residents (Dragan 19.12.2026): login + invitation mail from info@.

Who: every former patron on Patreon (patron_status former_patron, not paying under any email) with an email Patreon
still shows. Left out: anyone already invited, members in scripts/preview-exclude.json (Patreon member ids, e.g. El Figo,
who is never written to), pages marked alwaysActive, guest logins (they have their own Mission Control) and logins ISR
locked by hand on the admin page.

One login per DJ (Dragan 18.12.2026): an existing Firebase account of that email is used (its locked resident login
becomes the preview login), otherwise one is made with the Patreon email. access/{uid}: role "preview", locked
(disabled, disabledBy "patreon") like every former resident's login, slug of their page (or a new one), Patreon member
id. resident/app.js shows Mission Control reading only (firestore.rules preview()), 14 days from the first visit.
Joining Patreon again unlocks the login and makes it a resident login by itself (scripts/patreon_logins.py).

The mail (portal/preview-mail.js) carries a one-time welcome link resident/?invite=<token> (invites/, valid 30 days):
the DJ picks a password there, same as the welcome link from the admin page.

MailerLite export (Dragan 25.12.2026, MAILERLITE=<Drive file id> of the CSV export of the active subscribers with the
columns Email, Name, Last name, DJ Name, Insta handle; read with ISR's Google account, archive_drive.Archive.connect):
- former residents without an email at Patreon get the address whose name, DJ name or Instagram handle matches one of
  their Patreon names exactly (normalized), only if exactly one address matches and that address matches nobody else and
  is no Patreon member's address,
- former residents with an email at Patreon are only written to if that address is an active MailerLite subscriber
  (not unsubscribed or bounced there).
The most recent former residents go first (last charge).

Run by hand (.github/workflows/preview-invites.yml):
  MODE=count  only counts, writes and sends nothing
  MODE=send   makes the logins and sends the mails, one every GAP seconds (spread out, like the launch mail)
  ONLY=<member ids, comma separated>  just these (e.g. a first test)   LIMIT=<n>  at most n
Nothing personal is printed (the repository is public): only counts."""
import datetime as dt, json, os, re, secrets, sys, time, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from sync_patreon import members, nkey, paying, load_extra
from paypal_donations import FS, render, SITE, GUEST_FROM
from activity_log import log as act

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def slugify(x):  # same as admin/app.js
    x = unicodedata.normalize("NFKD", x).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", x).strip("-")


def all_access(s, fs):
    out, token = {}, None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: next(iter(v.values()), None) for k, v in d.get("fields", {}).items()}
            out[d["name"].rsplit("/", 1)[1]] = f
        token = j.get("nextPageToken")
        if not token:
            return out


def _n(x):
    x = unicodedata.normalize("NFKD", x or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", x)


def _strip(k):
    return re.sub(r"^(dj|deejay)|(dj|deejay|official|music)$", "", k)


def _keys(names):
    out = set()
    for nm in names:
        k = _n(nm)
        for kk in (k, _strip(k)):
            if len(kk) >= 5:
                out.add(kk)
    return out


def mailerlite(s, project, file_id, ms):
    """(active subscriber addresses, {member id: address} for former residents without an email at Patreon)."""
    import csv, io
    from archive_drive import Archive
    ar = Archive(s, project)
    if not ar.connect():
        raise SystemExit("MailerLite export: ISR's Google account is not connected")
    r = ar.g.get(f"https://www.googleapis.com/drive/v3/files/{file_id}", params={"alt": "media"}, timeout=120); r.raise_for_status()
    rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))
    active = {x["Email"].strip().lower() for x in rows if x.get("Email")}
    known = {m["email"] for m in ms if m["email"]}
    idx = {}
    for x in rows:
        e = (x.get("Email") or "").strip().lower()
        if not e or e in known:
            continue
        ks = {_n((x.get("Name") or "") + (x.get("Last name") or ""))} | _keys([x.get("DJ Name") or "", x.get("Insta handle") or ""])
        for k in ks:
            if len(k) >= 5:
                idx.setdefault(k, set()).add(e)
    found = {}
    for m in ms:
        if m["status"] != "former_patron" or m["email"]:
            continue
        hits = set().union(*[idx.get(k, set()) for k in _keys(m["names"])] or [set()])
        if len(hits) == 1:
            found[m["id"]] = next(iter(hits))
    taken = {}
    for mid, e in found.items():
        taken[e] = taken.get(e, 0) + 1
    return active, {mid: e for mid, e in found.items() if taken[e] == 1}


def main():
    mode = os.environ.get("MODE", "count")
    only = {x.strip() for x in os.environ.get("ONLY", "").split(",") if x.strip()}
    limit = int(os.environ.get("LIMIT") or 0)
    gap = float(os.environ.get("GAP") or 4)
    s, project = session()
    fs = FS(s, project)
    load_extra(fs)
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    ms = members(os.environ["PATREON_TOKEN"])
    res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
    by_slug = {r["slug"]: r for r in res}
    by_key = {}
    for r in res:
        for k in (nkey(r["name"]), nkey(r["slug"])):
            by_key.setdefault(k, r)
    manual = {mid: slug for slug, mid in json.load(open(os.path.join(ROOT, "patreon-map.json"))).items()}
    exclude = set(json.load(open(os.path.join(ROOT, "scripts", "preview-exclude.json"))))

    def page_of(m):
        return by_slug.get(manual.get(m["id"])) or next((by_key[nkey(n)] for n in m["names"] if n and len(nkey(n)) >= 3 and nkey(n) in by_key), None)

    if mode == "test":  # one sample of the mail to an admin, picked by sha256(email)[:16] (TEST_HASH), nothing else written
        import hashlib
        want = os.environ.get("TEST_HASH", "").strip()
        r = s.get(f"{fs.base}/admins", params={"pageSize": 300}, timeout=30); r.raise_for_status()
        to = next((d["name"].rsplit("/", 1)[1] for d in r.json().get("documents", [])
                   if hashlib.sha256(d["name"].rsplit("/", 1)[1].lower().encode()).hexdigest()[:16] == want), None)
        if not to:
            raise SystemExit("test: no admin with that hash")
        for lang in [x.strip() for x in os.environ.get("TEST_LANG", "").split(",") if x.strip()] or ["en"]:
            fs.add("mail", {**GUEST_FROM, "to": to, "kind": "preview-invite-test", "t": dt.datetime.now(dt.timezone.utc),
                            "message": render("preview", name="DJ Name", link=f"{SITE}resident/", site=SITE, lang=lang)})
            print("test mail queued", lang)
        return
    ml_active, ml_mail = mailerlite(s, project, os.environ["MAILERLITE"], ms) if os.environ.get("MAILERLITE") else (None, {})
    if ml_mail:
        ms = [{**m, "email": ml_mail[m["id"]], "fromMailerlite": True} if m["id"] in ml_mail else m for m in ms]
    pay_mail = {m["email"] for m in ms if paying(m) and m["email"]}
    pay_ids = {m["id"] for m in ms if paying(m)}
    acc = all_access(s, fs)
    acc_mail = {}
    for uid, a in acc.items():
        if a.get("email"):
            acc_mail.setdefault(str(a["email"]).lower(), uid)
    acc_pid = {a.get("pid"): uid for uid, a in acc.items() if a.get("pid")}
    used_slugs = set(by_slug) | {a.get("slug") for a in acc.values() if a.get("slug")}

    n = {"former": 0, "no email": 0, "email from MailerLite": 0, "not active in MailerLite": 0, "pays again": 0, "excluded": 0, "always active": 0, "already invited": 0, "guest login": 0,
         "locked by ISR": 0, "active login": 0, "to invite": 0, "sent": 0}
    seen = set()
    todo = []
    for m in ms:
        if m["status"] != "former_patron" or paying(m) or m["id"] in pay_ids:
            continue
        if only and m["id"] not in only:
            continue
        n["former"] += 1
        mail = m["email"]
        if not mail:
            n["no email"] += 1; continue
        if m.get("fromMailerlite"):
            n["email from MailerLite"] += 1
        elif ml_active is not None and mail not in ml_active:
            n["not active in MailerLite"] += 1; continue
        if mail in pay_mail:
            n["pays again"] += 1; continue
        if mail in seen:
            continue
        seen.add(mail)
        if m["id"] in exclude:
            n["excluded"] += 1; continue
        p = page_of(m)
        if p and p.get("alwaysActive"):
            n["always active"] += 1; continue
        uid = acc_mail.get(mail) or acc_pid.get(m["id"])
        a = acc.get(uid) if uid else None
        if a:
            if a.get("previewInvitedAt"):
                n["already invited"] += 1; continue
            if a.get("role") == "guest":
                n["guest login"] += 1; continue
            if a.get("disabled") and a.get("disabledBy") not in (None, "", "patreon"):
                n["locked by ISR"] += 1; continue
            if not a.get("disabled"):
                n["active login"] += 1; continue
        todo.append((m, p, uid, a))
    todo.sort(key=lambda x: x[0].get("charge") or "", reverse=True)  # the most recent former residents first
    n["to invite"] = len(todo)
    if limit:
        todo = todo[:limit]
    inv = [a for a in acc.values() if a.get("previewInvitedAt") and not a.get("test")]
    print("invited so far:", json.dumps({"invited": len(inv), "opened": sum(1 for a in inv if a.get("previewStart")),
                                         "back as resident": sum(1 for a in inv if a.get("previewBackAt"))}))
    print("former residents:", json.dumps(n))
    if mode != "send":
        print("count only, nothing written or sent")
        return

    now = dt.datetime.now(dt.timezone.utc)
    for i, (m, p, uid, a) in enumerate(todo):
        mail = m["email"]
        if p:
            slug, name, new = p["slug"], p["name"], False
        elif a and a.get("slug"):
            slug, name, new = a["slug"], a.get("name") or "", bool(a.get("isNew"))
        else:
            name = next((x.strip() for x in m["names"] if x and x.strip()), "") or mail.split("@")[0]
            base = slugify(name) or "resident"; slug, k = base, 2
            while slug in used_slugs:
                slug, k = f"{base}-{k}", k + 1
            new = True
        used_slugs.add(slug)
        name = name or (a or {}).get("name") or mail.split("@")[0]
        pw = secrets.token_urlsafe(18) + "Aa1!"
        if not uid:
            u = s.post(f"{idt}/accounts:lookup", json={"email": [mail]}, timeout=30); u.raise_for_status()
            users = u.json().get("users") or []
            uid = users[0]["localId"] if users else None
        if uid:  # one login per DJ: the account they have gets a temporary password for the welcome link
            s.post(f"{idt}/accounts:update", json={"localId": uid, "password": pw, "emailVerified": True}, timeout=30).raise_for_status()
        else:
            c = s.post(f"{idt}/accounts", json={"email": mail, "password": pw, "emailVerified": True, "displayName": name}, timeout=30)
            c.raise_for_status(); uid = c.json()["localId"]
        token = secrets.token_urlsafe(24)
        fs.set(f"invites/{token}", {"uid": uid, "email": mail, "name": name, "pw": pw, "t": now}, merge=False)
        fs.set(f"access/{uid}", {"role": "preview", "disabled": True, "disabledBy": "patreon", "email": mail, "name": name, "slug": slug,
                                 "pid": m["id"], "isNew": new, "via": (a or {}).get("via") or "preview", "invite": token,
                                 "previewInvitedAt": now, **({} if a else {"t": now})})
        fs.add("mail", {**GUEST_FROM, "to": mail, "kind": "preview-invite", "t": now,
                        "message": render("preview", name=name, link=f"{SITE}resident/?invite={token}", site=SITE)})
        act(fs, "account", "Probezugang angelegt und Einladung verschickt (ehemaliger Resident)", uid=uid, slug=slug, name=name, ref=f"access/{uid}")
        n["sent"] += 1
        if i + 1 < len(todo):
            time.sleep(gap)
    print("done:", json.dumps({"sent": n["sent"]}))


if __name__ == "__main__":
    main()
