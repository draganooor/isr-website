"""PayPal donations → supporter booking link for accepted guest DJs (runs in the calendar sync loop).

Reads ISR's PayPal transactions (Transaction Search API; PayPal shows new payments there with up to ~3 hours delay).
A donation from the e-mail address of an accepted guest (status approved or booked) who hasn't had a supporter link yet
sends the supporter email with a personal booking link for the portal (guest/book.html; formerly Koalendar) for the donor's tier: under 20 → supporterLowLink, 20 or more →
supporterHighLink (config/guestMail, set on the admin page). Every donation is kept in "donations"; the ones that match
no guest show up on the admin page so ISR can send the link by hand.

Needs the repository secrets PAYPAL_CLIENT_ID and PAYPAL_SECRET (a PayPal REST app with "Transaction search")."""
import datetime as dt, json, os, subprocess, secrets
import requests

PP = os.environ.get("PAYPAL_API", "https://api-m.paypal.com")
SITE = "https://ibizastardustradio.com/"  # main address since the switch on 17.12.2026 (beta subdomain before)
HIGH = 20.0


def _val(v):
    for k in ("stringValue", "integerValue", "booleanValue", "doubleValue", "timestampValue"):
        if k in v:
            return v[k]
    if "mapValue" in v:
        return {k: _val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    if "arrayValue" in v:
        return [_val(x) for x in v["arrayValue"].get("values", [])]
    return None


def _enc(x):
    if isinstance(x, bool):
        return {"booleanValue": x}
    if isinstance(x, (int, float)):
        return {"doubleValue": float(x)}
    if isinstance(x, dt.datetime):
        return {"timestampValue": x.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    if isinstance(x, dict):
        return {"mapValue": {"fields": {k: _enc(v) for k, v in x.items()}}}
    if isinstance(x, (list, tuple)):
        return {"arrayValue": {"values": [_enc(v) for v in x]}}
    return {"stringValue": str(x)}


class FS:
    def __init__(self, s, project):
        self.s, self.base = s, f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"

    def get(self, path):
        r = self.s.get(f"{self.base}/{path}", timeout=30)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        return {k: _val(v) for k, v in r.json().get("fields", {}).items()}

    def set(self, path, data, merge=True):
        params = [("updateMask.fieldPaths", k) for k in data] if merge else None
        self.s.patch(f"{self.base}/{path}", params=params, json={"fields": {k: _enc(v) for k, v in data.items()}}, timeout=30).raise_for_status()

    def add(self, coll, data):
        web = data["message"].get("web") if coll == "mail" and isinstance(data.get("message"), dict) else None
        if web:  # web version of the mail in any language, opened by the link on top (portal/mails.js, mail/index.html)
            data = {**data, "message": {k: v for k, v in data["message"].items() if k != "web"}}
            try:
                self.web_mail(web["id"], web["kind"], web["args"])
            except Exception as e:  # the mail itself still goes out
                print("web version of a mail failed:", type(e).__name__)
        self.s.post(f"{self.base}/{coll}", json={"fields": {k: _enc(v) for k, v in data.items()}}, timeout=30).raise_for_status()

    def web_mail(self, wid, kind, args):
        self.set(f"mailweb/{wid}", {"kind": kind, "args": args, "until": dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=365)}, merge=False)

    def query(self, coll, field, value):
        q = {"structuredQuery": {"from": [{"collectionId": coll}], "where": {"fieldFilter": {
            "field": {"fieldPath": field}, "op": "EQUAL", "value": _enc(value)}}}}
        r = self.s.post(self.base + ":runQuery", json=q, timeout=30); r.raise_for_status()
        return [(d["document"]["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d["document"].get("fields", {}).items()})
                for d in r.json() if d.get("document")]


BOOK_PAGE = "https://guest.ibizastardustradio.com/book/"
# Mails to guests go out from info@ (Dragan, 07.12.2026); resident mails keep the extension's default sender (residents@).
GUEST_FROM = {"from": "Ibiza Stardust Radio <info@ibizastardustradio.com>", "replyTo": "info@ibizastardustradio.com"}


def retry_guest_from(fs):
    """If the SMTP account may not send as info@, the extension marks the mail ERROR: send it once more from the
    default sender (Reply-To stays info@), so no guest mail is lost."""
    n = 0
    for mid, m in fs.query("mail", "delivery.state", "ERROR"):
        if not m.get("from") or m.get("fromRetried"):
            continue
        fs.set(f"mail/{mid}", {"fromRetried": True})
        fs.add("mail", {k: v for k, v in m.items() if k not in ("from", "delivery", "fromRetried")} | {"retryOf": mid})
        n += 1
    return n


def mail_lang(fs, email):
    """The language the DJ picked in Mission Control (Dragan 19.12.2026: every mail in that language), else English."""
    try:
        return next((a["lang"] for _, a in fs.query("access", "email", (email or "").strip().lower()) if a.get("lang")), "en")
    except Exception:
        return "en"


def render(kind, **a):
    """One of ISR's mails (portal/mails.js): {subject, html, text, web}; FS.add("mail", ...) stores web, the version in any language."""
    out = subprocess.run(["node", os.path.join(os.path.dirname(__file__), "render_mail.mjs"), kind, "-"], input=json.dumps(a),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def transactions(since, until):
    cid, secret = os.environ.get("PAYPAL_CLIENT_ID", "").strip(), os.environ.get("PAYPAL_SECRET", "").strip()
    tok = requests.post(f"{PP}/v1/oauth2/token", auth=(cid, secret), data={"grant_type": "client_credentials"}, timeout=30)
    tok.raise_for_status()
    h = {"Authorization": "Bearer " + tok.json()["access_token"]}
    page, out = 1, []
    while True:
        r = requests.get(f"{PP}/v1/reporting/transactions", headers=h, timeout=60, params={
            "start_date": since.strftime("%Y-%m-%dT%H:%M:%SZ"), "end_date": until.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "fields": "transaction_info,payer_info", "page_size": 500, "page": page})
        r.raise_for_status()
        d = r.json(); out += d.get("transaction_details", [])
        if page >= d.get("total_pages", 1):
            return out
        page += 1


def _norm(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return " ".join("".join(c if c.isalnum() else " " for c in s).split())


def match_by_name(everyone, donor, note):
    """Strong: the payer's full name is the guest's first + last name, or the DJ name is in the PayPal note.
    Weak (only suggested on the admin page): the DJ name or the guest's last name is part of the payer's name."""
    d, n = _norm(donor), f" {_norm(note)} "
    strong, weak = [], []
    for gid, g in everyone:
        real, dj, last = _norm(f"{g.get('firstName') or ''} {g.get('lastName') or ''}"), _norm(g.get("name")), _norm(g.get("lastName"))
        if (d and len(real.split()) >= 2 and d == real) or (len(dj) >= 4 and f" {dj} " in n):
            strong.append((gid, g))
        elif d and ((len(dj) >= 4 and f" {dj} " in f" {d} ") or (len(last) >= 3 and last in d.split())):
            weak.append((gid, g))
    return strong, weak


_archive = {"subs": None}


def archive_sub(fs, sub):
    """True for a subscription of the show archive (archiveSubs, see paypal_archive.py)."""
    if _archive["subs"] is None:
        try:
            import paypal_archive
            _archive["subs"] = {(d.get("sub") or "").strip() for _, d in paypal_archive.subs(fs)}
            import agency  # agency area (agency.py): the same
            _archive["subs"] |= {(d.get("sub") or "").strip() for _, d in agency.docs(fs, "agencySubs")} - {""}
        except Exception:
            _archive["subs"] = set()
    return sub in _archive["subs"]


def first_payment(fs, ti):
    """True for a one-off payment and for the very first payment of a PayPal subscription (that one counts as a
    donation); False for the follow-up payments of a subscription. A subscription we haven't seen yet is checked
    against the 62 days before this payment, so a monthly plan that started before this check existed still counts as
    a follow-up."""
    if not (ti.get("transaction_event_code") or "").startswith("T0002"):
        return True
    sub, tx = ti.get("paypal_reference_id"), ti.get("transaction_id")
    if not sub:
        return True  # PayPal didn't say which subscription: treat it like a donation, it shows on the admin page if unmatched
    if archive_sub(fs, sub):
        return False  # show archive subscription (paypal_archive.py): never a donation
    known = fs.get(f"paypalSubs/{sub}")
    if known:
        return known.get("firstTx") == tx
    at = dt.datetime.fromisoformat((ti.get("transaction_initiation_date") or "").replace("Z", "+00:00").replace("+0000", "+00:00"))
    earlier = [t for start in (at - dt.timedelta(days=62), at - dt.timedelta(days=31))
               for t in transactions(start, min(start + dt.timedelta(days=31), at - dt.timedelta(seconds=1)))
               if t.get("transaction_info", {}).get("paypal_reference_id") == sub
               and t.get("transaction_info", {}).get("transaction_id") != tx]
    fs.set(f"paypalSubs/{sub}", {"firstTx": "before " + at.strftime("%Y-%m-%d") if earlier else tx, "t": at}, merge=False)
    return not earlier


def run(s, project):
    if not os.environ.get("PAYPAL_CLIENT_ID") or not os.environ.get("PAYPAL_SECRET"):
        return "paypal: not configured"
    fs = FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    state = fs.get("config/paypal") or {}
    last = state.get("checkedUntil")
    # PayPal fills in payments late, so every run looks back a day from where the last one ended (max 31 days per call)
    since = (dt.datetime.fromisoformat(last.replace("Z", "+00:00")) - dt.timedelta(days=1)) if last else now - dt.timedelta(days=3)
    since = max(since, now - dt.timedelta(days=30))
    cfg = fs.get("config/guestMail") or {}
    guests, everyone = {}, []
    for st in ("approved", "booked", "expired"):  # expired: guest link ran out (guest_reminders.py), a donation still gets a supporter slot
        for gid, g in fs.query("guests", "status", st):
            if g.get("email") and not g.get("supporter"):
                guests.setdefault(g["email"].strip().lower(), (gid, g)); everyone.append((gid, g))
    sent = new = 0
    for t in transactions(since, now):
        ti, pi = t.get("transaction_info", {}), t.get("payer_info", {})
        tx, amount = ti.get("transaction_id"), float(ti.get("transaction_amount", {}).get("value") or 0)
        if not tx or amount <= 0 or ti.get("transaction_status") not in (None, "S"):
            continue  # only money that came in
        if (ti.get("custom_field") or "").startswith(("push:", "pushbuy:", "merch:", "gift:")):
            continue  # push message (paypal_push.py) or shop order (merch_orders.py) of Mission Control: not a donation
        if not first_payment(fs, ti):
            continue  # follow-up payments of a PayPal subscription are not donations (Dragan, 08.12.2026)
        if fs.get(f"donations/{tx}"):
            continue
        email = (pi.get("email_address") or "").strip().lower()
        nm = pi.get("payer_name", {})
        donor = nm.get("alternate_full_name") or " ".join(x for x in (nm.get("given_name"), nm.get("surname")) if x)
        when = ti.get("transaction_initiation_date") or now.isoformat()
        rec = {"email": email, "name": donor, "amount": amount, "currency": ti.get("transaction_amount", {}).get("currency_code", ""),
               "at": dt.datetime.fromisoformat(when.replace("Z", "+00:00").replace("+0000", "+00:00")), "status": "unmatched"}
        new += 1
        tier = "high" if amount >= HIGH else "low"
        hit, how = (guests.get(email), "paypal") if email in guests else (None, "")
        if not hit:  # guests often donate with another e-mail address: try the name and the PayPal note
            note = " ".join(x for x in (ti.get("transaction_note"), ti.get("transaction_subject")) if x)
            strong, weak = match_by_name(everyone, donor, note)
            if len(strong) == 1:
                hit, how = strong[0], "paypal-name"
            elif strong or weak:
                rec["suggest"] = [{"gid": gid, "name": g.get("name") or ""} for gid, g in (strong or weak)[:3]]
        if hit:  # the links come from config/guestMail, else the defaults in portal/guest-mail.js
            gid, g = hit
            guests.pop((g.get("email") or "").strip().lower(), None); everyone = [x for x in everyone if x[0] != gid]
            # personal booking link for the portal (guest/book.html), one key per guest and supporter tier
            kind, key = "supporter-" + tier, secrets.token_urlsafe(18)
            fs.set(f"guestBook/{key}", {"gid": gid, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"],
                                        "kind": kind, "status": "open", "t": now}, merge=False)
            link = SITE + "resident/?guest=" + key  # the guest's Mission Control (resident/guest.js), Supporter calendar
            fs.add("mail", {**GUEST_FROM, "to": g["email"], "kind": "guest-supporter", "t": now,
                            "message": render("supporter", cfg={**cfg, "supporterLowLink": link, "supporterHighLink": link},
                                              name=g.get("name"), title=g.get("title"), site=SITE, tier=tier, lang=mail_lang(fs, g["email"]))})
            fs.set(f"guests/{gid}", {"supporter": tier, "supporterAt": now, "supporterBy": how, "donation": amount,
                                     "supporterKey": key, "supporterKind": kind, "mailN": 1, "mailAt": now,
                                     **({"status": "approved"} if g.get("status") == "expired" else {})})
            rec.update(status="sent", guest=gid, tier=tier); sent += 1
        fs.set(f"donations/{tx}", rec, merge=False)
    fs.set("config/paypal", {"checkedUntil": now.strftime("%Y-%m-%dT%H:%M:%SZ")})
    return f"paypal: {new} new donations, {sent} supporter links sent"
