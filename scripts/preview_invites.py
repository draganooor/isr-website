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

MAIL_VERSION = 2  # 25.12.2026: rebuilt, multilingual invitation (portal/preview-mail.js)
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
    mcountry = sheet_countries(ar, ms, found)
    where = {}
    for x in rows:
        e = (x.get("Email") or "").strip().lower()
        loc = next((x.get(c) for c in ("Location", "Country", "country", "location") if x.get(c)), "")
        if e and loc:
            where[e] = loc.strip()
    return active, {mid: e for mid, e in found.items() if taken[e] == 1}, where, mcountry


# Where else a country stands (25.12.2026): the old guest submission form ("Country you are based in") and the
# old ISR Residents Database form ("Country you live in"). By address first, else by name / DJ name / Instagram
# when all hits agree. Returns {Patreon member id: country}.
SHEET_COUNTRY = [("1SER3NP1XxMiv-U-8jNdrI9graD_1BOewIuEy2Y64Fw4", "A:W", ("E-Mail-Adresse", "Email address"),
                  ("First name", "Surname", "DJ Name (please use exact formatting, so we can copy & paste)", "Instagram (just the handle, starting with @, not the link)"),
                  "Country you are based in"),
                 ("1LJxu0ufjX-GVeRnAjJNsBwTS_iayhUUPEKtCZ6YHWDM", "A:Z", ("Professional Email address ",),
                  ("First Name", "Surname", "DJ Name", "Instagram handle"), "Country you live in")]


def sheet_countries(ar, ms, ml_found):
    from archive_drive import SHEETS
    by_mail, by_key = {}, {}
    for sid, rng, mcols, ncols, ccol in SHEET_COUNTRY:
        try:
            r = ar.g.get(f"{SHEETS}/v4/spreadsheets/{sid}/values/{rng}", timeout=120); r.raise_for_status()
        except Exception as e:
            print("country sheet not readable:", type(e).__name__); continue
        v = r.json().get("values") or []
        if not v:
            continue
        h = v[0]; ix = {c: h.index(c) for c in set(mcols) | set(ncols) | {ccol} if c in h}
        if ccol not in ix:
            continue
        for row in v[1:]:
            g = lambda c: (row[ix[c]] if c in ix and ix[c] < len(row) else "").strip()
            c = g(ccol)
            if not c:
                continue
            for mc in mcols:
                if g(mc):
                    by_mail.setdefault(g(mc).lower(), c)
            names = [g(ncols[0]) + g(ncols[1])] + [g(x) for x in ncols[2:]]
            for k in _keys(names):
                by_key.setdefault(k, set()).add(c.lower())
    out = {}
    for m in ms:
        if m["status"] != "former_patron":
            continue
        c = by_mail.get(m["email"] or "") or by_mail.get(ml_found.get(m["id"], ""))
        if not c:
            hits = set().union(*[by_key.get(k, set()) for k in _keys(m["names"])] or [set()])
            c = next(iter(hits)) if len(hits) == 1 else ""
        if c:
            out[m["id"]] = c
    print("countries from the old form sheets:", len(out))
    return out


# Language of the invitation (Dragan 25.12.2026): the language picked in Mission Control, else the country from
# MailerLite, else the country domain of the address, else English. Any language can be picked on the web version.
LANGS = {"en", "de", "es", "it", "fr", "pt", "nl", "da", "cs", "el", "et", "fi", "hu", "bg", "hr", "bs", "sr", "tr", "ja", "pl", "ro", "sk",
         "sl", "mk", "sq", "sv", "no", "lt", "lv", "ru", "uk", "ca", "ar", "he", "zh", "ko", "hi", "id", "vi", "th"}
COUNTRY = {"italia": "it", "españa": "es", "espana": "es", "nederland": "nl", "holland": "nl", "schweiz": "de", "österreich": "de",
           "brasil": "pt", "polska": "pl", "hrvatska": "hr", "srbija": "sr", "magyar": "hu", "sverige": "sv", "norge": "no", "danmark": "da",
           "méxico": "es", "bosna": "bs", "hercegovina": "bs", "albenga": "it", "verona": "it", "vienna": "de", "wien": "de", "berlin": "de",
           "calpe": "es", "barcelona": "es", "madrid": "es", "mallorca": "es", "marseille": "fr", "senegal": "fr", "גרמניה": "he",
           "germany": "de", "deutschland": "de", "austria": "de", "switzerland": "de", "spain": "es", "mexico": "es", "argentina": "es",
           "colombia": "es", "chile": "es", "peru": "es", "venezuela": "es", "uruguay": "es", "ecuador": "es", "italy": "it", "france": "fr",
           "portugal": "pt", "brazil": "pt", "netherlands": "nl", "belgium": "nl", "denmark": "da", "czech": "cs", "czechia": "cs", "greece": "el",
           "cyprus": "el", "estonia": "et", "finland": "fi", "hungary": "hu", "bulgaria": "bg", "croatia": "hr", "bosnia": "bs", "serbia": "sr",
           "montenegro": "sr", "turkey": "tr", "türkiye": "tr", "japan": "ja", "poland": "pl", "romania": "ro", "moldova": "ro", "slovakia": "sk",
           "slovenia": "sl", "macedonia": "mk", "albania": "sq", "kosovo": "sq", "sweden": "sv", "norway": "no", "lithuania": "lt", "latvia": "lv",
           "russia": "ru", "ukraine": "uk", "israel": "he", "china": "zh", "taiwan": "zh", "hong kong": "zh", "korea": "ko", "india": "hi",
           "indonesia": "id", "vietnam": "vi", "viet nam": "vi", "thailand": "th", "egypt": "ar", "morocco": "ar", "saudi": "ar", "emirates": "ar",
           "lebanon": "ar", "jordan": "ar", "tunisia": "ar", "algeria": "ar"}
TLD = {"de": "de", "at": "de", "ch": "de", "es": "es", "mx": "es", "ar": "es", "co": "es", "cl": "es", "pe": "es", "it": "it", "fr": "fr",
       "pt": "pt", "br": "pt", "nl": "nl", "be": "nl", "dk": "da", "cz": "cs", "gr": "el", "ee": "et", "fi": "fi", "hu": "hu", "bg": "bg",
       "hr": "hr", "ba": "bs", "rs": "sr", "me": "sr", "tr": "tr", "jp": "ja", "pl": "pl", "ro": "ro", "sk": "sk", "si": "sl", "mk": "mk",
       "al": "sq", "se": "sv", "no": "no", "lt": "lt", "lv": "lv", "ru": "ru", "ua": "uk", "cat": "ca", "il": "he", "cn": "zh", "tw": "zh",
       "kr": "ko", "in": "hi", "id": "id", "vn": "vi", "th": "th", "eg": "ar", "ma": "ar", "sa": "ar", "ae": "ar"}


ENGLISH = ("kingodm", "dubai", "uk", "u.k", "great britain", "britain", "london", "us", "u.s", "america", "united kingdom", "england", "scotland", "wales", "ireland", "united states", "usa", "canada", "australia", "new zealand",
           "south africa", "nigeria", "ghana", "kenya", "jamaica", "trinidad", "malta", "singapore", "philippines")
GENERIC = {"com", "net", "org", "info", "io", "me", "co", "biz", "live", "email", "music", "uk", "us", "au", "ca", "nz", "ie", "za"}


def lang_source(a, mail, where):
    if a and a.get("lang") in LANGS:
        return "Mission Control language"
    loc = (where.get(mail) or "").lower()
    if loc:
        if any(k in loc for k in COUNTRY):
            return "country known, non-English"
        if any(k in loc for k in ENGLISH):
            return "country known, English-speaking"
        return "country not mapped: " + loc
    tld = mail.rsplit(".", 1)[-1]
    if tld in TLD:
        return "no country, country domain ." + tld
    return "no country, domain ." + tld


def report(s, fs, acc, todo, ms, where):
    import base64, subprocess, tempfile
    import hashlib
    # Bounces that came back to info@ later (Dragan's mailbox, not in the send log): BOUNCED = sha256(address)[:16], comma separated.
    # They are marked previewBounced and counted per group; nobody is mailed again anyway (one invitation per address).
    for h in [x.strip() for x in os.environ.get("BOUNCED", "").split(",") if x.strip()]:
        hit = [(uid, a) for uid, a in acc.items() if a.get("email") and hashlib.sha256(str(a["email"]).lower().encode()).hexdigest()[:16] == h]
        for uid, a in hit:
            if a.get("previewInvitedAt") and not a.get("previewBounced"):
                fs.set(f"access/{uid}", {"previewBounced": dt.datetime.now(dt.timezone.utc)}); a["previewBounced"] = True
        print("bounce", h, "->", [(a.get("previewOrder") or "newest") if a.get("previewInvitedAt") else "not invited" for _, a in hit] or "no login")
    cur = {m["email"]: m.get("currency") or "?" for m in ms if m["email"]}
    sent = {str(a.get("email")).lower(): a for a in acc.values() if a.get("previewInvitedAt") and not a.get("test") and a.get("email")}
    for grp in ("newest", "oldest"):
        mails = [e for e, a in sent.items() if (a.get("previewOrder") or "newest") == grp]
        src, curr = {}, {}
        for e in mails:
            k = lang_source(None, e, where); src[k] = src.get(k, 0) + 1
            c = cur.get(e, "?"); curr[c] = curr.get(c, 0) + 1
        print(f"sent ({grp}, {len(mails)}): language source", json.dumps(src, ensure_ascii=False), "currency", json.dumps(curr))
    src = {}
    for m, p, uid, a in todo:
        k = lang_source(a, m["email"], where); src[k] = src.get(k, 0) + 1
    print(f"not yet invited ({len(todo)}): language source", json.dumps(src, ensure_ascii=False))
    docs = fs.query("mail", "kind", "preview-invite")
    st, bad = {}, []
    for _, d in docs:
        dl = d.get("delivery") or {}
        g = (sent.get(str(d.get("to")).lower()) or {}).get("previewOrder") or "newest"
        k = dl.get("state") or "none"; st[f"{g} {k}"] = st.get(f"{g} {k}", 0) + 1
        if k not in ("SUCCESS", "PENDING", "PROCESSING", "none"):
            bad.append({"to": d.get("to"), "state": k, "error": dl.get("error"), "info": dl.get("info")})
    print("invitation mails by delivery state:", json.dumps(st))
    # who came back after an invitation: only in the encrypted part of the log
    for uid, a in acc.items():
        if a.get("previewInvitedAt") and a.get("previewBackAt"):
            bad.append({"back": a.get("name"), "slug": a.get("slug"), "group": f"mail {a.get('previewMail') or 1}, {a.get('previewOrder') or 'newest'}",
                        "invited": str(a.get("previewInvitedAt"))[:16], "first visit": str(a.get("previewStart"))[:16], "back at": str(a.get("previewBackAt"))[:16],
                        "role": a.get("role"), "disabled": a.get("disabled")})
    if bad:
        with tempfile.TemporaryDirectory() as t:
            open(f"{t}/r.json", "w").write(json.dumps(bad, default=str)); k = os.urandom(32).hex()
            subprocess.run(["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-salt", "-in", f"{t}/r.json", "-out", f"{t}/r.enc", "-pass", "pass:" + k], check=True)
            ek = subprocess.run(["openssl", "pkeyutl", "-encrypt", "-pubin", "-inkey", os.path.join(ROOT, "scripts/cleanup-pub.pem"), "-pkeyopt",
                                 "rsa_padding_mode:oaep"], input=k.encode(), capture_output=True, check=True).stdout
            print("REPORT-KEY", base64.b64encode(ek).decode()); print("REPORT-DATA", base64.b64encode(open(f"{t}/r.enc", "rb").read()).decode())


def unsubscribed(s, fs, acc):
    """unsub/{token} (written by mail/unsubscribe/) -> access.previewOptOut on the login invited with that token."""
    tok = {}
    for uid, a in acc.items():
        for k in ("previewToken", "invite"):
            if a.get(k):
                tok[a[k]] = uid
    n, token = 0, None
    while True:
        r = s.get(f"{fs.base}/unsub", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            t = d["name"].rsplit("/", 1)[1]; uid = tok.get(t)
            if uid and not acc[uid].get("previewOptOut"):
                fs.set(f"access/{uid}", {"previewOptOut": dt.datetime.now(dt.timezone.utc)}); acc[uid]["previewOptOut"] = True
            n += bool(uid)
        token = j.get("nextPageToken")
        if not token:
            return n


_dom = {}


def domain_ok(mail):
    import dns.resolver  # only a domain that no longer exists counts as dead (NXDOMAIN); timeouts and the like pass
    d = mail.rsplit("@", 1)[-1]
    if d not in _dom:
        try:
            dns.resolver.resolve(d, "MX", lifetime=10); _dom[d] = True
        except dns.resolver.NXDOMAIN:
            _dom[d] = False
        except Exception:
            _dom[d] = True
    return _dom[d]


def mail_lang(a, mail, where):
    if a and a.get("lang") in LANGS:
        return a["lang"]
    loc = (where.get(mail) or "").lower()
    for k, v in COUNTRY.items():
        if k in loc:
            return v
    return TLD.get(mail.rsplit(".", 1)[-1], "en")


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
        kind = os.environ.get("TEST_KIND") or "preview"
        for lang in [x.strip() for x in os.environ.get("TEST_LANG", "").split(",") if x.strip()] or ["en"]:
            if kind == "accept":  # sample of the guest acceptance (made-up DJ, dead booking link), with its web version
                msg = render("accept", cfg={**(fs.get("config/guestMail") or {}), "guestLink": f"{SITE}resident/?guest=test"}, name="DJ Name", title="Test Mix", site=SITE, lang=lang)
                fs.add("mail", {**GUEST_FROM, "to": to, "kind": "mail-test", "t": dt.datetime.now(dt.timezone.utc), "message": msg})
                stored = bool(fs.get("mailweb/" + msg["web"]["id"]))
                state = None
                for _ in range(24):
                    time.sleep(5)
                    mine = [m for _, m in fs.query("mail", "kind", "mail-test") if msg["web"]["id"] in ((m.get("message") or {}).get("html") or "")]
                    state = ((mine[0].get("delivery") or {}).get("state")) if mine else None
                    if state in ("SUCCESS", "ERROR"):
                        break
                print("test mail accept", lang, "| delivery", state, "| web version stored", stored, "|", msg["web"]["id"])
                continue
            fs.add("mail", {**GUEST_FROM, "to": to, "kind": "preview-invite-test", "t": dt.datetime.now(dt.timezone.utc),
                            "message": render("preview", name="DJ Name", link=f"{SITE}resident/", site=SITE, lang=lang)})
            print("test mail queued", lang)
        return
    ml_active, ml_mail, ml_where, m_country = mailerlite(s, project, os.environ["MAILERLITE"], ms) if os.environ.get("MAILERLITE") else (None, {}, {}, {})
    for m in ms:  # country from the old form sheets, used when MailerLite has none
        if m["id"] in m_country:
            e = ml_mail.get(m["id"]) or m["email"]
            if e and e not in ml_where:
                ml_where[e] = m_country[m["id"]]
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
    from contacts import blocked, key as contact_key
    gone = blocked(fs)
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
        if contact_key(mail) in gone:  # unsubscribed or undeliverable (contact database, scripts/contacts.py)
            n["unsubscribed or undeliverable"] = n.get("unsubscribed or undeliverable", 0) + 1; continue
        if not domain_ok(mail):  # dead domain: the mail server rejects it ("Domain not found"), 4 of the first 100 (25.12.)
            n["dead domain"] = n.get("dead domain", 0) + 1; continue
        todo.append((m, p, uid, a))
    # ORDER=newest (default): the most recent former residents first; ORDER=oldest: those who left longest ago first (Dragan 25.12.)
    oldest = os.environ.get("ORDER", "newest") == "oldest"
    todo.sort(key=lambda x: x[0].get("charge") or ("9" if oldest else ""), reverse=not oldest)
    n["to invite"] = len(todo)
    if limit:
        todo = todo[:limit]
    opted = unsubscribed(s, fs, acc)
    inv = [a for a in acc.values() if a.get("previewInvitedAt") and not a.get("test")]
    print("invited so far:", json.dumps({"invited": len(inv), "opened": sum(1 for a in inv if a.get("previewStart")),
                                         "back as resident": sum(1 for a in inv if a.get("previewBackAt"))}))
    groups = {}
    for a in inv:  # mail 1 = first English mail (25.12., newest 50), mail 2 = rebuilt multilingual mail
        g = groups.setdefault(f"mail {a.get('previewMail') or 1}, {a.get('previewOrder') or 'newest'}", {"invited": 0, "opened": 0, "back as resident": 0, "langs": {}})
        g["invited"] += 1; g["opened"] += bool(a.get("previewStart")); g["back as resident"] += bool(a.get("previewBackAt"))
        g["bounced (mailbox)"] = g.get("bounced (mailbox)", 0) + bool(a.get("previewBounced"))
        g["unsubscribed"] = g.get("unsubscribed", 0) + bool(a.get("previewOptOut"))
        # the welcome link deletes access.invite once a password is picked; previewStart = first time in Mission Control
        g["password set"] = g.get("password set", 0) + (not a.get("invite"))
        if a.get("invite"):  # link opened by a person (resident/app.js invites/{token}.openedAt, from 25.12.2026 evening), no password yet
            d = fs.get(f"invites/{a['invite']}")
            g["link opened, no password yet"] = g.get("link opened, no password yet", 0) + bool(d and d.get("openedAt"))
        g["password set, never in MC"] = g.get("password set, never in MC", 0) + (not a.get("invite") and not a.get("previewStart"))
        seen = a.get("previewSeen")
        if seen and str(seen) > g.get("last visit", ""):
            g["last visit"] = str(seen)[:16]
        g["langs"][a.get("previewLang") or "en"] = g["langs"].get(a.get("previewLang") or "en", 0) + 1
    print("by mail version:", json.dumps(groups))
    if mode == "report":  # how the language was picked + delivery of the invitations; personal data only encrypted
        report(s, fs, acc, todo, ms, ml_where)
        return
    if mode != "send":
        langs = {}
        for m, p, uid, a in todo:
            l = mail_lang(a, m["email"], ml_where); langs[l] = langs.get(l, 0) + 1
        print("languages of the next batch:", json.dumps(langs))
    print("former residents:", json.dumps(n))
    if mode != "send":
        print("count only, nothing written or sent")
        return

    now = dt.datetime.now(dt.timezone.utc)
    t_auth = time.time()
    for i, (m, p, uid, a) in enumerate(todo):
        if time.time() - t_auth > 2400:  # the access token lasts 1 hour; with one mail a minute a round runs longer (28.12.2026: 401 after 59 mails)
            s.headers["Authorization"] = session()[0].headers["Authorization"]; t_auth = time.time()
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
        lang = mail_lang(a, mail, ml_where)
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
                                 "pid": m["id"], "isNew": new, "via": (a or {}).get("via") or "preview", "invite": token, "previewToken": token,
                                 "previewInvitedAt": now, "previewMail": MAIL_VERSION, "previewLang": lang, "previewOrder": "oldest" if oldest else "newest",
                                 **({} if a else {"t": now})})
        msg = render("preview", name=name, link=f"{SITE}resident/?invite={token}", site=SITE, lang=lang, token=token)
        u = msg.pop("unsub", "")  # unsubscribe link in the mail and as List-Unsubscribe header (Dragan 28.12.2026)
        if u:
            msg["headers"] = {"List-Unsubscribe": f"<mailto:info@ibizastardustradio.com?subject=unsubscribe>, <{u}>"}
        fs.add("mail", {**GUEST_FROM, "to": mail, "kind": "preview-invite", "t": now, "message": msg})
        act(fs, "account", "Probezugang angelegt und Einladung verschickt (ehemaliger Resident)", uid=uid, slug=slug, name=name, ref=f"access/{uid}")
        n["sent"] += 1
        if i + 1 < len(todo):
            time.sleep(gap)
    print("done:", json.dumps({"sent": n["sent"]}))


if __name__ == "__main__":
    main()
