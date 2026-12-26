"""Resident logins follow Patreon (runs in the calendar sync loop every few minutes, and in the daily Patreon sync).

The rule (sync_patreon.paying): every paying patron has a working login, nobody else gets one through Patreon.
- Paying patron without a login: a login is created with the Patreon email and a random password nobody knows, linked
  to their resident page, or as a new resident (isNew) if there is none yet. A brand-new member (joined this or last
  month, no Firebase account before) gets the welcome mail (portal/welcome-mail.js, patreon mode) once, instead of the
  old Patreon instructions; they set their password with "Forgot password" on /resident (password_links.py).
- Declined (by the bank or the DJ): login locked right away (access/{uid}.disabled, disabledBy "patreon"),
  unlocked again by itself once a charge goes through.
- Cancelled: login stays until the membership runs out (sync_patreon.expiry), locked on that day.
- The resident page on the website is hidden and shown again together with the login (public/patreon, read by index.html).
Logins ISR locked by hand on the admin page are never unlocked here, and logins that have nothing to do with Patreon
(e.g. a test login, or a page marked alwaysActive) are left alone."""
import datetime as dt, json, os, re, secrets, unicodedata
from sync_patreon import members, nkey, paying, expiry, load_extra
from paypal_donations import FS, render, SITE
from activity_log import log as act
from access_requests import mail_key

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def slugify(x):  # same as admin/app.js
    x = unicodedata.normalize("NFKD", x).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", x).strip("-")


def known_dj_name(s, project, email):
    """The DJ name a new resident already gave us themselves, so their login gets exactly that name, never the Patreon name
    (Dragan 20.12.2026: the name in Mission Control is always the DJ name; Patreon names are often real names, or made from
    the e-mail, e.g. "Bookings Yugothebishop"). Sources in Dragan's order, by the DJ's e-mail:
    1. the field "DJ Name" of their latest Koalendar booking in the ISR calendar (up to 2 years back),
    2. their latest resident submission: sheets "4. Resident Upload" (B) and "2. Resident Promotion" (E),
    3. their latest guest submission: sheet "3. Guest Submissions" (F "DJ Name"), "1. Guest Promotion" (C), or their
       guest login in Mission Control (/guest, Firestore guests).
    Returns (name, source) or (None, None)."""
    import requests
    from sync_calendar import CAL, TZ
    mail = email.strip().lower()
    try:
        r = s.get(f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events",
                  params={"q": mail, "singleEvents": "true", "maxResults": 250, "orderBy": "startTime",
                          "timeMin": (dt.datetime.now(TZ) - dt.timedelta(days=730)).isoformat()}, timeout=30)
        r.raise_for_status()
        best = None
        for e in r.json().get("items", []):
            desc = e.get("description") or ""
            m = re.search(r"Guest\s*•[^(\n]*\(([^)\s]+@[^)\s]+)\)", desc)
            n = re.search(r"DJ Name\s*\n\s*([^\n]+)", desc)
            if m and n and m.group(1).strip().lower() == mail and n.group(1).strip():
                best = " ".join(n.group(1).split())  # ordered by start: the latest booking wins
        if best:
            return best, "Kalender"
    except Exception as e:
        print("calendar lookup of the DJ name failed:", e)
    try:
        import archive_drive as ad
        A = ad.Archive(s, project)
        if A.connect():
            def last(sheet, rng, mcol, ncols, skip=None):
                r = A.g.get(f"{ad.SHEETS}/v4/spreadsheets/{sheet}/values/'Form Responses 1'!{rng}", timeout=90)
                if not r.ok:
                    return None
                hit = None
                for row in r.json().get("values", [])[1:]:
                    row = row + [""] * 20
                    if any(row[c].strip().lower() == mail for c in mcol) and not (skip and skip(row)):
                        nm = next((" ".join(row[c].split()) for c in ncols if row[c].strip()), "")
                        hit = nm or hit  # later rows are later submissions
                return hit
            res = [last(ad.SHEET_ID, "A:I", [8], [1]), last(ad.PROMO_SHEET_ID, "A:F", [1], [4])]
            for n in res:
                if n:
                    return n, "Resident-Einreichung"
            for n in (last(ad.GUEST_SHEET_ID, "A:I", [1, 8], [5]), last(ad.GUEST_PROMO_SHEET_ID, "A:C", [1], [2])):
                if n:
                    return n, "Gast-Einreichung"
    except Exception as e:
        print("sheet lookup of the DJ name failed:", e)
    try:
        fs = FS(s, project)
        for coll in ("guests", "access"):
            for _, d in fs.query(coll, "email", mail):
                if d.get("name") and (coll == "guests" or d.get("role") == "guest"):
                    return " ".join(d["name"].split()), "Gast-Mission-Control"
    except Exception as e:
        print("guest lookup of the DJ name failed:", e)
    return None, None


PUSH_TIERS = re.compile(r"^(EMERGING TALENT|RISING STAR)\b", re.I)  # residencies with one push credit per paid month
PUSH_FROM = "2026-12"  # first month with an included push credit (Dragan 19.12.2026)


def tier_push(fs, pay, uid_of, dry=False, today=None):
    today = today or dt.date.today()
    issued = set(json.loads((fs.get("private/tierPushIssued") or {}).get("data") or "[]"))
    new = []
    for m in pay:
        if not PUSH_TIERS.match(m.get("tier") or ""):
            continue
        who = uid_of(m)
        if not who:
            continue
        if int(m.get("cadence") or 1) == 1:
            # monthly payers: the month of the last charge that went through
            if m.get("charge_status") != "Paid" or not re.match(r"^\d{4}-\d{2}-\d{2}$", m.get("charge") or ""):
                continue
            month, charge = m["charge"][:7], m["charge"]
        else:
            month, charge = today.strftime("%Y-%m"), ""
        if month < PUSH_FROM:
            continue
        tid = f"{who[0]}_{month}"
        if tid in issued:
            continue
        if not dry:
            fs.set(f"tierPush/{tid}", {"uid": who[0], "slug": who[1], "name": who[2], "month": month, "charge": charge,
                                       "tier": m.get("tier") or "", "t": dt.datetime.now(dt.timezone.utc)}, merge=False)
            act(fs, "push", f"1 Push-Credit gutgeschrieben (in der Residency enthalten, {month})", uid=who[0], slug=who[1], name=who[2], ref=f"tierPush/{tid}")
        issued.add(tid); new.append(tid)
    if new and not dry:
        fs.set("private/tierPushIssued", {"data": json.dumps(sorted(issued))}, merge=False)
    return f"tier push credits: {len(new)} new"


def active_list(ms, page_of, by_mail, by_pid, by_slug):
    """Every active (paying) resident with Patreon tier and start of the membership, for the list on the admin page
    (Dragan 24.12.2026, admin/residents.js). since = start of the current membership: after a break it is the day they came
    back. n is the DJ name (page or login), never the Patreon name; email and Patreon names are only there for the search. uid = their Mission Control login (access/{uid})."""
    out = []
    for m in ms:
        if not paying(m):
            continue
        p = page_of(m) or {}
        a = by_mail.get(m["email"]) or by_pid.get(m["id"]) or by_slug.get(p.get("slug")) or {}
        out.append({"id": m["id"], "n": p.get("name") or a.get("name") or "", "tier": m.get("tier") or m.get("last_tier") or "",
                    "cents": m.get("tier_cents") or 0, "since": m.get("joined") or "", "email": m["email"],
                    "names": sorted({n for n in m["names"] if n}),
                    **({"yearly": True, "renews": m.get("next") or ""} if int(m.get("cadence") or 1) == 12 else {}),
                    **({"until": expiry(m)} if m["status"] == "former_patron" or m.get("cancelled") else {}),
                    **({"uid": a["uid"]} if a.get("uid") else {})})
    return sorted(out, key=lambda x: x["id"])


def run(s, project, ms=None, dry=False):
    tok = os.environ.get("PATREON_TOKEN")
    if not tok and ms is None:
        return "patreon logins: PATREON_TOKEN missing"
    if s is None:
        if not os.environ.get("GCP_SA_KEY"):
            return "patreon logins: GCP_SA_KEY missing"
        from sync_calendar import session
        s, project = session()
    fs = FS(s, project)
    load_extra(fs)  # prize wheel: yearly memberships extended by won free months (sync_patreon.EXTRA)
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    ms = ms if ms is not None else members(tok)
    res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
    by_slug = {r["slug"]: r for r in res}
    by_key = {}
    for r in res:
        for k in (nkey(r["name"]), nkey(r["slug"])):
            by_key.setdefault(k, r)
    manual_rev = json.load(open(os.path.join(ROOT, "patreon-map.json")))  # slug → member id
    manual = {mid: slug for slug, mid in manual_rev.items()}

    def page_of(m):
        return by_slug.get(manual.get(m["id"])) or next((by_key[nkey(n)] for n in m["names"] if len(nkey(n)) >= 3 and nkey(n) in by_key), None)

    pay = [m for m in ms if paying(m) and m["email"]]
    pay_mail = {m["email"] for m in pay}
    pay_slugs = {p["slug"] for p in map(page_of, pay) if p}
    # plus the same match the daily sync uses for residents.json (resident → patron), so both always agree
    pay_ids = {m["id"] for m in ms if paying(m)}
    pay_keys = {nkey(n): m["id"] for m in ms if m["id"] in pay_ids for n in m["names"] if len(nkey(n)) >= 3}
    for r in res:
        if manual_rev.get(r["slug"]) in pay_ids or any(k in pay_keys for k in (nkey(r["name"]), nkey(r["slug"]))):
            pay_slugs.add(r["slug"])
    gone = [m for m in ms if not paying(m) and m["email"] and m["email"] not in pay_mail and m["status"] in ("former_patron", "declined_patron", "active_patron")]
    gone_mail = {m["email"] for m in gone}
    gone_slugs = {p["slug"] for p in map(page_of, gone) if p} - pay_slugs

    acc, guests, token = [], {}, None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: (v.get("stringValue") if "stringValue" in v else v.get("booleanValue")) for k, v in d.get("fields", {}).items()}
            f["uid"] = d["name"].rsplit("/", 1)[1]; f["email"] = (f.get("email") or "").lower()
            if f.get("role") == "guest":  # guest DJ login (resident/guest.js): no resident, see step 1
                guests[f["email"]] = f
                continue
            acc.append(f)
        token = j.get("nextPageToken")
        if not token:
            break
    acc_mail, acc_slug = {a["email"] for a in acc}, {a.get("slug") for a in acc}
    now = dt.datetime.now(dt.timezone.utc)
    # logins remember their Patreon member id ("pid"), so a DJ who changes the email on Patreon (e.g. takes over an account
    # someone else made for them as a gift) keeps the same login instead of getting a second one. Older logins get it
    # filled in from the email they were made with.
    mid_of_mail = {m["email"]: m["id"] for m in ms if m["email"]}
    for a in acc:
        if not a.get("pid") and mid_of_mail.get(a["email"]):
            a["pid"] = mid_of_mail[a["email"]]
            if not dry: fs.set(f"access/{a['uid']}", {"pid": a["pid"]})
    acc_pid = {a["pid"]: a for a in acc if a.get("pid")}
    pay_pid = {m["id"] for m in pay}
    gone_pid = {m["id"] for m in gone}
    # declined charge (not a cancellation): the resident gets an app push (resident_push.payment, Dragan 21.12.2026)
    dec = [m for m in gone if m["status"] == "declined_patron"]
    dec_mail, dec_pid = {m["email"] for m in dec}, {m["id"] for m in dec}
    dec_slugs = {p["slug"] for p in map(page_of, dec) if p} - pay_slugs
    # email changed on Patreon: the login moves to the new email (same login, same page), so the DJ signs in with it
    moved = []
    for m in pay:
        a = acc_pid.get(m["id"])
        if a and a.get("emailBy") == "admin":  # ISR set another login email by hand (e.g. Patreon only has an Apple relay address)
            continue
        if a and a.get("uid") and a["email"] != m["email"] and m["email"] not in acc_mail:
            if not dry:
                u = s.post(f"{idt}/accounts:update", json={"localId": a["uid"], "email": m["email"], "emailVerified": True}, timeout=30)
                if not u.ok:  # e.g. the new email already has another login: ISR sorts that out by hand
                    print("patreon logins: could not move a login to its new email:", a.get("slug"), u.status_code); continue
                fs.set(f"access/{a['uid']}", {"email": m["email"]})
            acc_mail.discard(a["email"]); acc_mail.add(m["email"]); a["email"] = m["email"]; moved.append(a.get("slug"))
    created, locked, unlocked, welcomed = [], [], [], []
    prev = (now.replace(day=1) - dt.timedelta(days=1)).strftime("%Y-%m")
    fresh = lambda m: (m.get("start") or "") >= prev  # joined this or last month (start is YYYY-MM)

    # a guest DJ who joins Patreon with ANOTHER email than their guest login: that guest login becomes the resident login
    # (moved to the Patreon email) instead of a second login next to it (Dragan 19.12.2026, NYSTERI NIGHT: guest login
    # with the DJ email, Patreon with the private one). Found by the mailbox (Gmail ignores dots and +labels) or by the
    # real name / DJ name / Instagram handle the guest gave us, which must match a Patreon name; only one guest may match.
    gdocs = {}

    def guest_of(m):
        if m["email"] in guests:
            return guests[m["email"]]
        mk = mail_key(m["email"])
        hit = [g for e, g in guests.items() if mail_key(e) == mk]
        if not hit:
            keys = {nkey(n) for n in m["names"] if n and len(nkey(n)) >= 5}
            if not keys:
                return None
            for g in guests.values():
                gid = g.get("gid")
                if gid and gid not in gdocs:
                    gdocs[gid] = fs.get(f"guests/{gid}") or {}
                d = gdocs.get(gid) or {}
                mine = {nkey(f"{d.get('firstName') or ''} {d.get('lastName') or ''}"), nkey(d.get("name")), nkey(g.get("name")),
                        nkey((d.get("instagram") or "").lstrip("@"))}
                if keys & {k for k in mine if len(k) >= 5}:
                    hit.append(g)
        return hit[0] if len(hit) == 1 else None

    # 1. every paying patron has a login
    for m in pay:
        p = page_of(m)
        if m["email"] in acc_mail or (p and p["slug"] in acc_slug) or m["id"] in acc_pid:
            continue
        g = None if p else guest_of(m)
        name_from = None
        if p:
            slug, name, new = p["slug"], p["name"], False
        else:
            # never the Patreon name (Dragan 20.12.2026): the DJ name they gave us themselves; none known -> Mission Control
            # asks for it at the first login (access.nameMissing, resident/app.js chooseDjName)
            name, name_from = known_dj_name(s, project, m["email"])
            if not name and g and g.get("name"):
                name, name_from = " ".join(g["name"].split()), "Gast-Login"
            base = slugify(name or "") or "resident"; slug, i = base, 2
            while slug in by_slug or slug in acc_slug:
                slug, i = f"{base}-{i}", i + 1
            new = True
        u = s.post(f"{idt}/accounts:lookup", json={"email": [m["email"]]}, timeout=30); u.raise_for_status()
        users = u.json().get("users") or []
        if g and g["email"] != m["email"] and users and users[0]["localId"] != g["uid"]:
            g = None  # the Patreon email already has its own Firebase login: link that one as before
        if not dry:
            if g and g["email"] != m["email"]:  # the guest login moves to the Patreon email, keeps its password
                uid = g["uid"]
                u = s.post(f"{idt}/accounts:update", json={"localId": uid, "email": m["email"], "emailVerified": True}, timeout=30)
                u.raise_for_status()
                guests[m["email"]] = g
                act(fs, "account", "Gast-Login zum Resident-Login umgewandelt (statt eines zweiten Logins), neue Login-Mail = Patreon-Mail",
                    uid=uid, slug=slug, name=name, ref=f"access/{uid}")
            elif users:  # e.g. made a login on /resident before: link that one
                uid = users[0]["localId"]
            else:
                c = s.post(f"{idt}/accounts", json={"email": m["email"], "password": secrets.token_urlsafe(24) + "Aa1!",
                                                   "emailVerified": True, "displayName": name or ""}, timeout=30); c.raise_for_status()
                uid = c.json()["localId"]
            # a guest DJ who joins Patreon with the same email: the same login becomes a resident login (merge=False drops
            # role "guest"); their guest slot stays a guest slot and their push credits stay with the login (Dragan 15.12.2026)
            was_guest = m["email"] in guests
            keep = {k: v for k, v in (fs.get(f"access/{uid}") or {}).items() if k in ("lang", "langs") and v} if was_guest else {}  # language already chosen
            fs.set(f"access/{uid}", {"slug": slug, "name": name or "", "email": m["email"], "isNew": new, "disabled": False, **keep,
                                     **({"nameMissing": True} if not p and not name else {}), **({"nameFrom": name_from} if name_from else {}),
                                     "via": "patreon", "pid": m["id"], "t": now, **({"wasGuest": guests[m["email"]].get("gid") or True} if was_guest else {})}, merge=False)
            if (not users or was_guest) and fresh(m):  # a new member: welcome mail with the way in, once (the login is made once)
                fs.set(f"access/{uid}", {"welcomeAt": now})
                fs.add("mail", {"to": m["email"], "kind": "welcome-patreon", "t": now,
                                "message": render("welcome", name=name or "there", link=f"{SITE}resident/", site=SITE, patreon=True, email=m["email"], lang=keep.get("lang") or "en")})
                welcomed.append(slug)
        if not dry:
            act(fs, "account", "Login angelegt (zahlt auf Patreon)" + (f", DJ-Name aus {name_from}" if name_from else ", DJ-Name noch unbekannt (wird beim ersten Login abgefragt)" if not p else "")
                + (", Willkommens-Mail verschickt" if slug in welcomed else ""),
                uid=uid, slug=slug, name=name, ref=f"access/{uid}")
        acc_mail.add(m["email"]); acc_slug.add(slug); created.append(slug)
        acc.append({"email": m["email"], "slug": slug, "name": name, "pid": m["id"]})

    # 1b. the Patreon tier on every paying patron's login (access/{uid}.tier): the booking calendar on /resident takes the
    # bookable hours and slots per month from it. residents.json only has residents with a page, so without this a new
    # resident fell back to the station-wide standard hours (Yugothebishop booked Wed 22:00 on a noon tier, 11.12.2026).
    tiers = {}
    for m in pay:
        if m.get("tier"):
            tiers.setdefault(m["email"], m["tier"])
    tier_pid = {m["id"]: m["tier"] for m in pay if m.get("tier")}
    for a in acc:
        t = tiers.get(a["email"]) or tier_pid.get(a.get("pid"))
        if a.get("uid") and t and a.get("tier") != t:
            if not dry: fs.set(f"access/{a['uid']}", {"tier": t})
            a["tier"] = t

    # 2. lock / unlock
    for a in acc:
        slug, mail = a.get("slug"), a["email"]
        page = by_slug.get(slug) or {}
        if page.get("alwaysActive"):
            continue
        pid = a.get("pid")
        ok = mail in pay_mail or slug in pay_slugs or (pid in pay_pid)
        off = not ok and (mail in gone_mail or slug in gone_slugs or (pid in gone_pid))
        if off and not a.get("disabled"):
            locked.append(slug)
            if not dry:
                fs.set(f"access/{a['uid']}", {"disabled": True, "disabledBy": "patreon"})
                act(fs, "account", "Login gesperrt: Patreon-Zahlung abgelehnt oder Mitgliedschaft beendet", uid=a["uid"], slug=slug,
                    name=a.get("name", ""), ref=f"access/{a['uid']}")
                if mail in dec_mail or slug in dec_slugs or pid in dec_pid:
                    try:
                        import resident_push
                        resident_push.payment(s, project, a["uid"])
                    except Exception as e:
                        print("payment push failed:", e)
        elif ok and a.get("disabled") and a.get("disabledBy") == "patreon":
            unlocked.append(slug)
            if not dry:
                # a former resident with a preview login (scripts/preview_invites.py) who joined again: full resident login
                back = {"role": "resident", "previewBackAt": now} if a.get("role") == "preview" else {}
                fs.set(f"access/{a['uid']}", {"disabled": False, "disabledBy": "", **back})
                act(fs, "account", ("Probezugang wird zum Resident-Login: wieder auf Patreon beigetreten" if back else
                                    "Login wieder freigeschaltet: Patreon-Zahlung ist durchgegangen"), uid=a["uid"], slug=slug,
                    name=a.get("name", ""), ref=f"access/{a['uid']}")
    # 2b. every paying resident, also those without a page yet, for basic offers that all paying residents get alike
    # (the show archive's free month, mixcloud_archive.py). Kept in private/ (no rule lets anyone read it, only this
    # server): {slug: {"n": name, "k": [name keys from Patreon and the page, to find their old shows in Drive]}}.
    by_mail = {a["email"]: a for a in acc if a.get("slug")}
    paid = {}
    for m in pay:
        p = page_of(m)
        a = by_mail.get(m["email"]) or acc_pid.get(m["id"]) or {}
        slug = (p or {}).get("slug") or a.get("slug")
        if not slug or (a.get("disabled") and a.get("disabledBy") != "patreon"):
            continue  # locked by ISR by hand
        e = paid.setdefault(slug, {"n": (p or {}).get("name") or a.get("name") or "", "k": []})
        for n in list(m["names"]) + [e["n"]]:
            k = nkey(n)
            if len(k) >= 3 and k not in e["k"]:
                e["k"].append(k)
    for slug in pay_slugs:  # matched by the page name only (same rule as residents.json)
        if slug not in paid and slug in by_slug:
            paid[slug] = {"n": by_slug[slug]["name"], "k": [k for k in {nkey(by_slug[slug]["name"])} if len(k) >= 3]}
    data = json.dumps(paid, sort_keys=True, ensure_ascii=False)
    if not dry and (fs.get("private/paying") or {}).get("data") != data:
        fs.set("private/paying", {"data": data, "n": len(paid)}, merge=False)
    # list of all active residents with their tier on the admin page. adminconfig/ is readable by admins only
    adata = json.dumps(active_list(ms, page_of, by_mail, acc_pid, {a["slug"]: a for a in acc if a.get("slug")}), sort_keys=True, ensure_ascii=False)
    if not dry and (fs.get("adminconfig/residents") or {}).get("data") != adata:
        fs.set("adminconfig/residents", {"data": adata, "t": now}, merge=False)
    # 2b'. day each paying resident joined (start of their Patreon membership, also those without a page): the residents
    # list in the community chat shows the newest residents first (Dragan 16.12.2026). public/joined = {slug: "YYYY-MM-DD"}
    joined = {}
    for m in pay:
        p = page_of(m)
        a = by_mail.get(m["email"]) or acc_pid.get(m["id"]) or {}
        slug = (p or {}).get("slug") or a.get("slug")
        if slug and re.match(r"^\d{4}-\d{2}-\d{2}$", m.get("joined") or ""):
            joined[slug] = max(joined.get(slug, ""), m["joined"])
    for r in res:  # matched by the page name only (same rule as residents.json)
        mid = manual_rev.get(r["slug"]) if manual_rev.get(r["slug"]) in pay_ids else next((pay_keys[k] for k in (nkey(r["name"]), nkey(r["slug"])) if k in pay_keys), None)
        m = next((x for x in ms if x["id"] == mid), None) if mid and r["slug"] not in joined else None
        if m and re.match(r"^\d{4}-\d{2}-\d{2}$", m.get("joined") or ""):
            joined[r["slug"]] = m["joined"]
    jdata = json.dumps(joined, sort_keys=True)
    if not dry and joined and (fs.get("public/joined") or {}).get("data") != jdata:
        fs.set("public/joined", {"data": jdata, "n": len(joined)}, merge=False)

    # 2c. prize wheel: one spin a month for every login, right after the payment for monthly payers (scripts/prize_wheel.py)
    by_slug_acc = {a.get("slug"): a for a in acc if a.get("slug") and a.get("uid")}

    def uid_of(m):
        a = by_mail.get(m["email"]) if by_mail.get(m["email"], {}).get("uid") else by_slug_acc.get((page_of(m) or {}).get("slug"))
        if not a or not a.get("uid") or (a.get("disabled") and a.get("disabledBy") != "patreon"):
            return None
        return a["uid"], a.get("slug") or "", a.get("name") or ""
    try:
        import prize_wheel
        wheel = prize_wheel.issue(fs, acc, pay, uid_of, dry=dry)
        wheel += prize_wheel.notify(fs, pay, uid_of, dry=dry)
    except Exception as e:
        wheel = f"prize wheel failed: {e}"

    # 2d. push credit included in the two highest residencies (Dragan 19.12.2026): Emerging Talent and Rising Star get one
    # push credit per paid month, as soon as that month's Patreon payment is through (yearly payers: one on the 1st of
    # every month). Kept in tierPush/{uid}_{YYYY-MM}; paypal_push.py adds them to the paid credits in pushCredits/{uid}.
    try:
        wheel += "; " + tier_push(fs, pay, uid_of, dry=dry)
    except Exception as e:
        wheel += f"; tier push credits failed: {e}"

    # 2e. Fast-Track invitations (Dragan 20.12.2026): status of every friend a resident invited and the €25 credit,
    # usable once the friend has paid the residency 3 times (referrals/{gid}, wallet/{uid}; scripts/referrals.py)
    try:
        import referrals
        wheel += "; " + referrals.run(fs, ms, acc, dry=dry)
    except Exception as e:
        wheel += f"; referrals failed: {e}"

    # 3. resident pages on the website follow the same rule within minutes: public/patreon = {slug: shown?}, applied by
    # index.html over residents.json (which the daily Patreon sync updates as well). New residents appear only once ISR
    # approved their profile; this only hides them again when they stop paying.
    vis = {r["slug"]: (r["slug"] in pay_slugs) for r in res if not r.get("alwaysActive")}
    for a in acc:
        pid = a.get("pid")
        if a.get("slug") and a["slug"] not in by_slug and (a["email"] in pay_mail or a["email"] in gone_mail or pid in pay_pid or pid in gone_pid):
            vis[a["slug"]] = a["email"] in pay_mail or pid in pay_pid  # logins without anything to do with Patreon (tests) stay untouched
    vis.update({slug: True for slug in created})
    cur = (fs.get("public/patreon") or {}).get("data")
    changed = cur != json.dumps(vis, sort_keys=True)
    if changed and not dry:
        fs.set("public/patreon", {"data": json.dumps(vis, sort_keys=True), "t": now}, merge=False)
    old = json.loads(cur) if cur else {}
    was = lambda k: old.get(k, by_slug.get(k, {}).get("active", True))
    hidden = sum(1 for k, v in vis.items() if not v and was(k))
    shown = sum(1 for k, v in vis.items() if v and not was(k))
    if dry:  # resident page names are public anyway
        print("pages that would change:", sorted(k for k, v in vis.items() if v != bool(was(k)) and k in by_slug))
    w = "would be " if dry else ""
    return (f"patreon logins: {len(pay)} paying, {w}created {len(created)} ({len(welcomed)} welcome mails), {w}moved to a new email {len(moved)}, {w}locked {len(locked)}, {w}unlocked {len(unlocked)}, pages {w}hidden {hidden}, {w}shown again {shown}; {wheel}"
            )
