"""ISR's own contact database, replaces MailerLite (Dragan 28.12.2026): everyone ISR may send a round mail or an invitation to.

Kept in Firestore, readable by admins only (rule adminconfig/{doc}), shown in the admin tab "Kontakte" (admin/contacts.js):
  adminconfig/contacts-0 … contacts-f  {data: JSON list of contacts}, spread by the first hex digit of key(address)
  adminconfig/contactblock  {data: JSON {key(address): [reason, day]}}: who was taken out, only as a hash. Nobody on it is
                            ever added again, whatever source they turn up in.
  adminconfig/contactstate  {data: JSON}: what has been read already (mailbox, MailerLite files) and the numbers per run
  adminconfig/contactremove {list: [addresses]}: "Entfernen" on the admin page, done and emptied here
A contact: e address, n name, dj DJ name, ig Instagram, c country, g group (Resident, Ex-Resident, Gast, Sonstige), src where
it came from, t day it was added, u token of its unsubscribe link (mail/unsubscribe/?t=<u>), check = not to be written to
yet (see below), soft = days a mail came back because the mailbox was full, dup = same name + DJ name under another address.
Names are copied as they are, never corrected.

Added by itself: people on Patreon (paying or former) and accepted guests. Guests who were only declined are not added.
Taken out by itself:
  - unsubscribed: unsub/{token} (link in the mails), access.previewOptOut, "unsubscribe" answers in the info@ mailbox
  - undeliverable for good: the mailbox doesn't exist or is closed, the domain no longer exists (delivery log mail/ and the
    returned mails in the info@ mailbox). A full mailbox only counts after 3 returned mails on different days; rejections because of a block
    list, spam filter or greylisting are no reason at all (the address is fine).
Only this list changes. Logins, bookings, pages and Patreon data stay as they are, and mails about someone's own booking or
login don't look at it. Every round mail has to: blocked(fs) before sending, and the unsubscribe link with the contact's token.

MailerLite files in the Drive folder "Claude" are picked up by their name: *_active.csv (first import), *_unsubscribed.csv,
*_bounced.csv, *_junk.csv / *_spam.csv (block list). Until the unsubscribed and bounced files were read, people who were around
before the last import into MailerLite but are not among its active subscribers may have unsubscribed there: they get check = true.

The mailbox is the Drive folder "ISR Postfach" (one text file per mail, copied by ISR's server).
UNSUB = mail numbers (last part of the file name, e.g. 23655) that Claude read as a wish to be taken out although the
wording wasn't recognised. Prints numbers only, never addresses (the repository and its logs are public)."""
import csv, datetime as dt, hashlib, io, json, os, re, secrets, sys, time, unicodedata
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLAUDE_FOLDER = "1P1B_T_5WFXBFPWdPrvST-W6nXHfApdHR"
MAILBOX_FOLDER = "1ujtI7CkrqLT-QghNnLumRd0d4x4bu5KJ"
OWN = ("ibizastardustradio.com", "adado.de")
SOFT_MAX = 3
REASONS = {"unsub": "abgemeldet", "bounce": "unzustellbar", "admin": "von Hand entfernt", "never": "nie anschreiben"}


# ---------- addresses ----------
def norm_mail(x):
    return (x or "").strip().strip("<>").lower()


def valid(e):
    return bool(re.fullmatch(r"[^@\s,;<>\"]+@[a-z0-9\u0080-\uffff-]+(\.[a-z0-9\u0080-\uffff-]+)+", e)) and ".." not in e and len(e) <= 200


def own(e):
    d = e.rsplit("@", 1)[-1]
    return any(d == o or d.endswith("." + o) for o in OWN)


def key(e):
    """One key per mailbox: Gmail ignores dots and +tags, googlemail.com is gmail.com."""
    e = norm_mail(e)
    local, _, dom = e.rpartition("@")
    if dom in ("gmail.com", "googlemail.com"):
        e = local.split("+")[0].replace(".", "") + "@gmail.com"
    return hashlib.sha256(e.encode()).hexdigest()


def blocked(fs):
    """Keys of everyone who must not get a round mail; test with key(address) in blocked(fs)."""
    return set(json.loads((fs.get("adminconfig/contactblock") or {}).get("data") or "{}"))


# ---------- returned mails ----------
HARD = re.compile(r"\b5\.1\.(1|2|3|6|10)\b|\b5\.2\.1\b|overquotaperm|user unknown|unknown user|no such (user|recipient|mailbox|address)|"
                  r"(user|recipient|mailbox|account|address)( address)?( rejected)?:? ?(is |was )?(does not exist|doesn't exist|not found|unknown|disabled|inactive|deactivated|no longer)|"
                  r"does not exist|mailbox unavailable|account (that you tried to reach|has been disabled)|invalid (recipient|mailbox)|"
                  r"domain not found|host or domain name not found|unrouteable address|recipient not found|name service error.{0,80}host not found", re.I)
FULL = re.compile(r"\b[45]\.2\.2\b|over ?quota|out of storage|mailbox (is )?full|quota exceeded|insufficient storage", re.I)
NOFAULT = re.compile(r"blocked using|block ?list|blacklist|\bspam|spf|dkim|dmarc|reputation|greylist|policy|sender (address )?rejected|"
                     r"client host|try again later|rate limit|timed out|connection refused|sender verify", re.I)


def classify(text):
    """hard = the address is dead, soft = mailbox full, "" = says nothing about the address."""
    t = re.sub(r"\s+", " ", text or "")
    if re.search(r"overquotaperm", t, re.I):
        return "hard"
    if FULL.search(t):
        return "soft"
    if re.search(r"user unknown|doesn't have an? \S+ account|domain not found|does not exist|no such user|\b5\.1\.1\b", t, re.I):
        return "hard"
    if NOFAULT.search(t):
        return ""
    return "hard" if HARD.search(t) else ""


def split_mail(raw):
    """(header {name: value}, body) of one file of "ISR Postfach"."""
    raw = raw.lstrip("\ufeff").replace("\r\n", "\n")
    head, _, body = raw.partition("\n\n")
    h = {}
    for line in head.split("\n"):
        k, sep, v = line.partition(":")
        if sep and k.strip() and k.strip() not in h:
            h[k.strip()] = v.strip()
    return h, body


def sender(h):
    v = h.get("Von", "")
    m = re.search(r"<([^<>\s]+@[^<>\s]+)>", v) or re.search(r"([^\s<>\"]+@[^\s<>\"]+)", v)
    return norm_mail(m[1]) if m else ""


def is_returned(h):
    return bool(re.search(r"mailer-daemon|postmaster@|mail delivery (system|subsystem)", h.get("Von", ""), re.I))


def returned(h, body):
    """[(address, "hard"|"soft")] of a returned mail; [] for a mere delay notice."""
    if re.search(r"delayed|warning|still being retried|\(delay\)", h.get("Betreff", ""), re.I) or "THIS IS A WARNING ONLY" in body:
        return []
    out = []
    parts = re.split(r"(?m)^\s*<([^<>\s]+@[^<>\s]+)>[^\n:]*:", body)
    for a, why in zip(parts[1::2], parts[2::2]):
        k = classify(why)
        if k:
            out.append((norm_mail(a), k))
    return out


# "unsubscribe" in the languages ISR's invitation goes out in; only counts if the mail says little else
WISH = re.compile(r"unsub+scri|take me off|remove me|stop (sending|emailing|mailing)|opt.?out|abmelden|abbestell|austragen|"
                  r"dar(me|se)? de baja|cancelar (la |a |mi )?(sus|subs)cri|desuscri|disiscri|cancella(mi|temi)|d[ée]sabonn|d[ée]sinscri|"
                  r"cancelar inscri|descadastr|uitschrijven|afmelden|odjav|одјав|odhl[aá]s|wypis|avregistrer|afmeld|avmeld|peruuta|dezabon|odhlás|leiratkoz|abonelikten", re.I)


def own_words(body):
    """What the sender wrote themselves: without the quoted mail below it and without quote lines."""
    out = []
    for line in body.split("\n"):
        s = line.strip()
        if s.startswith(">"):
            continue
        if re.match(r"(-{2,}|_{5,}|Von:|From:|De:|Da:|Od:|Van:|Fra:|Från:)", s) or re.search(r"(wrote|schrieb|escribi[oó]|ha scritto|a écrit|escreveu|schreef|napisa\w*|je napis\w*).{0,60}:\s*$", s) \
                or re.match(r"(On|Am|El|Il|Le|Em|Op) .{0,120}(@|\d{4})", s) or "ibizastardustradio.com" in s.lower():
            break
        if s:
            out.append(s)
    return " ".join(out)


def wants_out(h, body):
    if is_returned(h) or h.get("Betreff", "") == "" and not body.strip():
        return False
    sub = h.get("Betreff", "").strip()
    if re.fullmatch(r"\W*(please )?unsubscribe\W*", sub, re.I):  # the unsubscribe button of Gmail & Co. (List-Unsubscribe header)
        return True
    if not re.match(r"(re|aw|antw|sv|r|odg|rv|res|ynt|vs)\s*:", sub, re.I):  # only answers to a mail of ours; newsletters say "unsubscribe" too
        return False
    w = own_words(body)
    return len(w) <= 160 and bool(WISH.search(w))


# ---------- the database ----------
def text_key(x):
    x = unicodedata.normalize("NFKD", x or "").lower()
    return re.sub(r"[\W_]+", "", x)


class Contacts:
    def __init__(self, contacts=(), block=None, state=None, today=None):
        self.by = {key(c["e"]): c for c in contacts}
        self.block, self.state = block or {}, state or {}
        self.today = today or dt.date.today().isoformat()
        self.n = {}

    def count(self, what, k=1):
        self.n[what] = self.n.get(what, 0) + k

    def add(self, email, src, group="", since="", **f):
        """Adds the address or fills what is still empty. since = when they came to ISR (day), for the check mark."""
        e = norm_mail(email)
        if not valid(e):
            self.count("invalid address"); return None
        if own(e):
            return None
        k = key(e)
        if k in self.block:
            return None
        f = {a: str(v).strip() for a, v in f.items() if v and str(v).strip()}
        c = self.by.get(k)
        if c is None:
            c = self.by[k] = {"e": e, "src": src, "t": self.today, "g": group or "Sonstige", "u": secrets.token_urlsafe(24), **f}
            if src != "MailerLite" and self.state.get("active") and not self.state.get("mlChecked") and (not since or since <= self.state["active"]):
                c["check"] = True
            self.count("added " + src)
        else:
            for a, v in f.items():
                if not c.get(a):
                    c[a] = v
            if src == "MailerLite" and c.pop("check", None):
                self.count("check cleared")
            if group and c.get("g") != group:
                if not (group == "Gast" and c.get("g") in ("Resident", "Ex-Resident")):
                    c["g"] = group
        return c

    def remove(self, email=None, why="bounce", k=None):
        """Takes the address out for good; True if it was on the list."""
        k = k or key(email)
        if k not in self.block:
            self.block[k] = [why, self.today]
        c = self.by.pop(k, None)
        if c:
            self.count("removed " + why)
        return bool(c)

    def soft(self, email, day):
        c = self.by.get(key(email))
        if not c or day in c.get("soft", []):
            return
        c["soft"] = c.get("soft", []) + [day]
        if len(c["soft"]) >= SOFT_MAX:
            self.remove(email, "bounce")

    def mark_doubles(self):
        seen = {}
        for k, c in self.by.items():
            c.pop("dup", None)
            n, d = text_key(c.get("n")), text_key(c.get("dj"))
            if len(n) >= 4 and len(d) >= 3:
                seen.setdefault((n, d), []).append(c)
        for l in seen.values():
            if len(l) > 1:
                for c in l:
                    c["dup"] = True


# ---------- storage ----------
def load(fs):
    j = lambda doc, empty: json.loads((fs.get("adminconfig/" + doc) or {}).get("data") or empty)
    cs = [c for h in "0123456789abcdef" for c in j("contacts-" + h, "[]")]
    return Contacts(cs, j("contactblock", "{}"), j("contactstate", "{}"))


def save(s, fs, db):
    """All documents in one step, so a run that breaks off never leaves half a list."""
    shards = {h: [] for h in "0123456789abcdef"}
    for k, c in sorted(db.by.items()):
        shards[k[0]].append(c)
    docs = {"contacts-" + h: l for h, l in shards.items()} | {"contactblock": db.block, "contactstate": db.state}
    root = fs.base.split("/v1/", 1)[1]
    writes = [{"update": {"name": f"{root}/adminconfig/{d}", "fields": {
        "data": {"stringValue": json.dumps(v, ensure_ascii=False, separators=(",", ":"))}, "t": {"timestampValue": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}}}}
        for d, v in docs.items()]
    s.post(fs.base + ":commit", json={"writes": writes}, timeout=60).raise_for_status()


def all_docs(s, fs, coll):
    token = None
    while True:
        r = s.get(f"{fs.base}/{coll}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=60); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            from paypal_donations import _val
            yield d["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token:
            return


# ---------- Drive ----------
def drive_files(g, q, order="createdTime"):
    token = None
    while True:
        r = g.get("https://www.googleapis.com/drive/v3/files", params={"q": q, "fields": "nextPageToken,files(id,name,createdTime)", "pageSize": 1000,
                                                                       "orderBy": order, **({"pageToken": token} if token else {})}, timeout=60)
        r.raise_for_status(); j = r.json()
        yield from j.get("files", [])
        token = j.get("nextPageToken")
        if not token:
            return


def drive_text(g, fid):
    for i in range(4):
        r = g.get(f"https://www.googleapis.com/drive/v3/files/{fid}", params={"alt": "media"}, timeout=120)
        if r.status_code not in (403, 429, 500, 502, 503) or i == 3:
            break
        time.sleep(2 ** i)
    r.raise_for_status()
    return r.content.decode("utf-8-sig", "replace")


def ml_kind(name):
    m = re.search(r"_(active|unsubscribed|bounced|junk|spam|unconfirmed)\b[^/]*\.csv$", name.lower())
    return m[1] if m else ""


def import_ml(db, name, text):
    """One MailerLite export. active: added. unsubscribed / bounced / junk: blocked."""
    kind, rows = ml_kind(name), list(csv.DictReader(io.StringIO(text)))
    g = lambda x, *cols: next((x[c].strip() for c in cols if (x.get(c) or "").strip()), "")
    if kind == "active":
        # the day MailerLite last got new subscribers: whoever came to ISR later was never in there and can't have unsubscribed there
        db.state["active"] = max((g(x, "Subscribed")[:10] for x in rows), default="") or db.today
        for x in rows:
            nm = " ".join(v for v in (g(x, "Name"), g(x, "Last name")) if v)
            db.add(g(x, "Email", "email"), "MailerLite", n=nm, dj=g(x, "DJ Name"), ig=g(x, "Insta handle"), c=g(x, "Location", "Country"))
    elif kind in ("unsubscribed", "bounced", "junk", "spam"):
        for x in rows:
            e = g(x, "Email", "email")
            if e:
                db.remove(e, "bounce" if kind == "bounced" else "unsub")
        db.count(f"rows in {kind} file", len(rows))
        db.state[kind] = db.today
    done = db.state.setdefault("files", [])
    done.append(name)
    if db.state.get("unsubscribed") and db.state.get("bounced") and not db.state.get("mlChecked"):
        db.state["mlChecked"] = db.today
        for c in db.by.values():
            if c.pop("check", None):
                db.count("check cleared")


def read_mailbox(db, g, extra=()):
    """New mails since the last run (the first run reads the whole folder)."""
    extra = {str(x) for x in extra}
    last = db.state.get("mail", "")
    q = f"'{MAILBOX_FOLDER}' in parents and trashed = false and mimeType = 'text/plain'"
    files = [f for f in drive_files(g, q + (f" and createdTime > '{last}'" if last else "")) if re.search(r"_\d+\.txt$", f["name"])]
    if extra:
        have = {f["id"] for f in files}
        for x in extra:
            files += [f for f in drive_files(g, q + f" and name contains '{int(x)}'") if f["id"] not in have and f["name"].endswith(f"_{int(x)}.txt")]
    with ThreadPoolExecutor(4) as ex:
        texts = list(ex.map(lambda f: drive_text(g, f["id"]), files))
    for f, raw in zip(files, texts):
        one_mail(db, f["name"], raw, forced=f["name"].rsplit("_", 1)[1][:-4] in extra)
        db.state["mail"] = max(db.state.get("mail", ""), f["createdTime"])
    db.count("mails read", len(files))


def one_mail(db, name, raw, forced=False):
    h, body = split_mail(raw)
    if is_returned(h):
        for a, k in returned(h, body):
            if own(a):
                continue
            db.count("returned mails " + k)
            db.remove(a, "bounce") if k == "hard" else db.soft(a, name[:10])
        return
    who = sender(h)
    if not who or own(who):
        return
    if forced or wants_out(h, body):
        if not db.remove(who, "unsub"):  # wrote from an address that isn't on the list: Claude looks at the mail with this number
            print("unsubscribe from an address not on the list, mail no.", name.rsplit("_", 1)[1][:-4])


# ---------- domains that no longer exist ----------
def dead_domains(domains):
    """Only if two public resolvers both say the domain doesn't exist, or it says itself it takes no mail (null MX)."""
    import dns.resolver
    rs = []
    for ip in ("8.8.8.8", "1.1.1.1"):
        r = dns.resolver.Resolver(configure=False); r.nameservers = [ip]; r.lifetime = 12; rs.append(r)

    def dead(d):
        for r in rs:
            try:
                mx = list(r.resolve(d, "MX"))
                if not (len(mx) == 1 and str(mx[0].exchange) == "."):
                    return False
            except dns.resolver.NXDOMAIN:
                continue
            except Exception:
                return False
        return True
    ds = sorted(domains)
    with ThreadPoolExecutor(16) as ex:
        return {d for d, x in zip(ds, ex.map(dead, ds)) if x}


def check_domains(db):
    last = db.state.get("domains", "")
    if last and (dt.date.fromisoformat(db.today) - dt.date.fromisoformat(last)).days < 7:
        return
    doms = {c["e"].rsplit("@", 1)[1] for c in db.by.values()}
    dead = dead_domains(doms)
    hit = [c["e"] for c in db.by.values() if c["e"].rsplit("@", 1)[1] in dead]
    db.count("domains checked", len(doms)); db.count("dead domains", len(dead))
    if len(hit) > max(20, len(db.by) * 0.1):  # looks like a DNS problem, not like dead domains
        print("domain check skipped:", len(hit), "contacts would go"); return
    for e in hit:
        db.remove(e, "bounce")
    db.state["domains"] = db.today


# ---------- one run ----------
def sources(db, s, fs, ar, first):
    """Patreon and accepted guests; on the first import also which contacts are former residents or old guests."""
    from sync_patreon import members, paying, load_extra
    load_extra(fs)
    ms = members(os.environ["PATREON_TOKEN"])
    never = set(json.load(open(os.path.join(ROOT, "scripts", "preview-exclude.json"))))
    acc = dict(all_docs(s, fs, "access"))
    names = {a.get("pid"): a.get("name") for a in acc.values() if a.get("pid")}
    found = {}
    if first:
        f = next((x for x in drive_files(ar.g, f"'{CLAUDE_FOLDER}' in parents and trashed = false", "createdTime desc") if ml_kind(x["name"]) == "active"), None)
        if f:
            from preview_invites import mailerlite, SHEET_COUNTRY
            from archive_drive import SHEETS
            _, found, _, _ = mailerlite(s, fs.base.split("/projects/")[1].split("/")[0], f["id"], ms)
            for sid, rng, mcols, _, _ in SHEET_COUNTRY[:1]:  # "3. Guest Submissions": label only, adds nobody
                r = ar.g.get(f"{SHEETS}/v4/spreadsheets/{sid}/values/{rng}", timeout=120); r.raise_for_status()
                v = r.json().get("values") or [[]]
                ix = [v[0].index(c) for c in mcols if c in v[0]]
                for row in v[1:]:
                    for i in ix:
                        c = db.by.get(key(row[i])) if i < len(row) and "@" in row[i] else None
                        if c and c["g"] == "Sonstige":
                            c["g"] = "Gast"
    pay = {m["email"] for m in ms if m["email"] and paying(m)}
    for m in ms:
        e = m["email"] or found.get(m["id"], "")
        if not e:
            continue
        if m["id"] in never:
            db.remove(e, "never"); continue
        p = paying(m)
        if not p and m["status"] not in ("former_patron", "declined_patron"):
            continue  # follows ISR on Patreon for free, never was a resident
        if not p and e in pay:
            continue
        real = next((x.strip() for x in m["names"] if x and x.strip()), "")
        db.add(e, "Patreon", "Resident" if p else "Ex-Resident", since=m.get("first") or m.get("joined") or "", n=real, dj=names.get(m["id"]))
    for _, x in all_docs(s, fs, "guests"):
        if x.get("status") in ("approved", "booked", "done", "expired", "resident") and x.get("email"):
            db.add(x["email"], "Gast", "Gast", since=str(x.get("t") or "")[:10], dj=x.get("name"), ig=x.get("instagram"))
    return acc


def removals(db, s, fs, acc):
    tok = {c["u"]: k for k, c in db.by.items() if c.get("u")}
    for a in acc.values():
        if a.get("email"):
            for f in ("previewToken", "invite"):
                if a.get(f):
                    tok[a[f]] = key(a["email"])
            if a.get("previewOptOut"):
                db.remove(a["email"], "unsub")
    for t, _ in all_docs(s, fs, "unsub"):
        if t in tok:
            db.remove(k=tok[t], why="unsub")
    for _, m in fs.query("mail", "delivery.state", "ERROR"):
        to = m.get("to")
        for a in to if isinstance(to, list) else [to]:
            d = m.get("delivery") or {}
            if a and classify(json.dumps([d.get("error"), d.get("info")], default=str)) == "hard":
                db.remove(a, "bounce")


def by_hand(db, s, fs):
    l = (fs.get("adminconfig/contactremove") or {}).get("list") or []
    for e in l:
        db.remove(e, "admin")
    return l


def clear_by_hand(s, fs, done):
    if done:
        s.post(fs.base + ":commit", json={"writes": [{"transform": {"document": fs.base.split("/v1/", 1)[1] + "/adminconfig/contactremove", "fieldTransforms": [
            {"fieldPath": "list", "removeAllFromArray": {"values": [{"stringValue": e} for e in done]}}]}}]}, timeout=30).raise_for_status()


def main():
    dry = os.environ.get("MODE") == "count"
    from sync_calendar import session
    from paypal_donations import FS
    from archive_drive import Archive
    s, project = session()
    fs = FS(s, project)
    ar = Archive(s, project)
    if not ar.connect():
        raise SystemExit("ISR's Google account is not connected")
    db = load(fs)
    before, first = len(db.by), not db.state.get("active")
    hand = by_hand(db, s, fs)
    fl = [f for f in drive_files(ar.g, f"'{CLAUDE_FOLDER}' in parents and trashed = false") if ml_kind(f["name"]) and f["name"] not in db.state.get("files", [])]
    for f in sorted(fl, key=lambda f: ml_kind(f["name"]) == "active"):  # block lists first
        import_ml(db, f["name"], drive_text(ar.g, f["id"]))
    if not db.state.get("active"):
        raise SystemExit("no MailerLite export of the active subscribers found")
    acc = sources(db, s, fs, ar, first)
    removals(db, s, fs, acc)
    read_mailbox(db, ar.g, [x for x in re.findall(r"\d+", os.environ.get("UNSUB", ""))])
    check_domains(db)
    db.mark_doubles()
    groups, why = {}, {}
    for c in db.by.values():
        groups[c["g"]] = groups.get(c["g"], 0) + 1
    for r, _ in db.block.values():
        why[r] = why.get(r, 0) + 1
    db.state["last"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    print("contacts:", json.dumps({"before": before, "now": len(db.by), "groups": groups, "to be checked": sum(1 for c in db.by.values() if c.get("check")),
                                   "possible doubles": sum(1 for c in db.by.values() if c.get("dup")), "blocked": why}, ensure_ascii=False))
    print("this run:", json.dumps(db.n, ensure_ascii=False))
    if dry:
        print("count only, nothing written"); return
    save(s, fs, db)
    clear_by_hand(s, fs, hand)


if __name__ == "__main__":
    main()
