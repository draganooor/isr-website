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

    pay_mail = {m["email"] for m in ms if paying(m) and m["email"]}
    pay_ids = {m["id"] for m in ms if paying(m)}
    acc = all_access(s, fs)
    acc_mail = {}
    for uid, a in acc.items():
        if a.get("email"):
            acc_mail.setdefault(str(a["email"]).lower(), uid)
    acc_pid = {a.get("pid"): uid for uid, a in acc.items() if a.get("pid")}
    used_slugs = set(by_slug) | {a.get("slug") for a in acc.values() if a.get("slug")}

    n = {"former": 0, "no email": 0, "pays again": 0, "excluded": 0, "always active": 0, "already invited": 0, "guest login": 0,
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
    n["to invite"] = len(todo)
    if limit:
        todo = todo[:limit]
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
