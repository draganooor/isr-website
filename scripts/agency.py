"""Agency area (Dragan 01.01.2027): a booking page per resident with all their sets, bio, press kit with tech rider (PDF) and a
booking request form. Extra service, show archive included: PRICE a month or PRICE_YEAR a year plus VAT. Runs in the calendar
sync loop, before paypal_archive.py.

Page: {SITE}agency/?dj=<slug> (agency/agency.js, the PDF is made there in the browser: agency/kit.js). The resident fills in the
tech rider and adds photos, mixes and videos in Mission Control, tab "Agency" (resident/agency.js) -> agency/{slug}.
Members stay members (Dragan 01.01.2027): whoever leaves the radio keeps the page, the ISR sets on it and this tab while the
subscription runs. The login is locked as always (patreon_logins.py); access/{uid}.agency = True opens only the agency area.

OPEN = False: only the test login (slug isr-test) sees the tab, without paying; no PayPal plan exists yet. run()
1. once OPEN: makes the two PayPal plans and checks every subscription agencySubs/{slug} with PayPal itself,
2. writes public/agency {open, slugs, player, plan ids}: slugs are the pages that are online. A subscription that ends or a
   login locked by ISR only hides the page, nothing is deleted. paypal_archive.py gives these slugs all their shows,
3. ends a monthly show archive subscription once the agency area is paid (it is included); a yearly one is reported to ISR,
4. mails each booking request agencyRequests/{id} to the DJ. Answering goes straight to the person who asked (reply-to).
   Requests are deleted after KEEP_DAYS, or right away when the page is not online.
PLAYER: Mixcloud allows its player on commercial pages only with written consent, so the page links to Mixcloud until ISR has it.
The log of the sync job is public: never print names or addresses."""
import datetime as dt, html, os, re
import requests
import paypal_donations as pp

OPEN = False
PLAYER = False
PRICE, PRICE_YEAR = "17.80", "178.00"  # net, 12 months for the price of 10 (Dragan 01.01.2027)
TEST = "isr-test"
CHECK_MINUTES = 60
MAX_A_DAY = 20  # requests mailed to one DJ per day
KEEP_DAYS = 30
ISR = "info@ibizastardustradio.com"


def when(x):
    return dt.datetime.fromisoformat(str(x).replace("Z", "+00:00")) if x else None


def docs(fs, coll):
    from paypal_push import all_docs
    return list(all_docs(fs, coll))


def active_slugs(fs):
    """Slugs with a paid agency area, for paypal_archive.py."""
    return [slug for slug, d in docs(fs, "agencySubs") if d.get("active")]


def ensure_plans(fs, h, conf):
    from paypal_archive import TAX
    new = {}
    for field, pfield, unit, price, label in (("planId", "price", "MONTH", PRICE, "monthly"), ("planYearId", "priceYear", "YEAR", PRICE_YEAR, "yearly")):
        if conf.get(field) and conf.get(pfield) == price and conf.get("tax") == TAX:
            continue
        prod = conf.get("productId")
        if not prod:
            r = requests.post(f"{pp.PP}/v1/catalogs/products", headers=h, timeout=30, json={"name": "ISR Agency Page", "type": "SERVICE", "category": "SOFTWARE",
                "description": "Your booking page with all your sets, press kit and tech rider, show archive included"})
            r.raise_for_status(); prod = conf["productId"] = new["productId"] = r.json()["id"]
        r = requests.post(f"{pp.PP}/v1/billing/plans", headers=h, timeout=30, json={
            "product_id": prod, "name": f"ISR Agency Page ({label})", "status": "ACTIVE", "description": f"Booking page and show archive, {label}",
            "billing_cycles": [{"frequency": {"interval_unit": unit, "interval_count": 1}, "tenure_type": "REGULAR", "sequence": 1, "total_cycles": 0,
                                "pricing_scheme": {"fixed_price": {"value": price, "currency_code": "EUR"}}}],
            "payment_preferences": {"auto_bill_outstanding": True, "payment_failure_threshold": 1}, "taxes": {"percentage": TAX, "inclusive": False}})
        r.raise_for_status(); pid = r.json()["id"]
        new.update({field: pid, pfield: price, "plans": (conf.get("plans") or []) + [pid]}); conf.update(new)
        fs.set("public/agency", new)
    if conf.get("tax") != TAX or conf.get("clientId") != os.environ["PAYPAL_CLIENT_ID"].strip():
        new = {"tax": TAX, "clientId": os.environ["PAYPAL_CLIENT_ID"].strip()}
        conf.update(new); fs.set("public/agency", new)


def subscription(h, sid):
    r = requests.get(f"{pp.PP}/v1/billing/subscriptions/{sid}", headers=h, params={"fields": "plan"}, timeout=30)
    if r.status_code == 404:
        return {}
    r.raise_for_status()
    return r.json()


def check_subs(fs, h, conf, now):
    checked = 0
    for slug, d in docs(fs, "agencySubs"):
        sid, last = (d.get("sub") or "").strip(), when(d.get("checked"))
        if last and d.get("checkedSub") == sid and now - last < dt.timedelta(minutes=CHECK_MINUTES):
            continue
        j = subscription(h, sid) if re.fullmatch(r"[A-Za-z0-9-]{1,64}", sid) else {}
        status = j.get("status") or "unknown"
        ok = status == "ACTIVE" and j.get("plan_id") in (conf.get("plans") or []) and (j.get("custom_id") or "") == "agency:" + slug
        fs.set(f"agencySubs/{slug}", {"status": status if ok or status != "ACTIVE" else "ACTIVE (wrong plan or resident)", "active": ok, "checked": now, "checkedSub": sid})
        checked += 1
        acc = fs.get(f"access/{d['uid']}") if d.get("uid") else None
        if acc and acc.get("slug") == slug and bool(acc.get("agency")) != ok:  # keeps the agency area open after the residency
            fs.set(f"access/{d['uid']}", {"agency": ok})
        if ok and not d.get("archiveDone"):
            end_archive(fs, h, slug, now)
            fs.set(f"agencySubs/{slug}", {"archiveDone": True})
    return checked


def end_archive(fs, h, slug, now):
    """The agency area includes the show archive: nobody pays twice."""
    a = fs.get(f"archiveSubs/{slug}") or {}
    sid = (a.get("sub") or "").strip()
    if not a.get("active") or not sid:
        return
    cycles = (subscription(h, sid).get("plan") or {}).get("billing_cycles") or []
    if any((c.get("frequency") or {}).get("interval_unit") == "MONTH" for c in cycles):
        r = requests.post(f"{pp.PP}/v1/billing/subscriptions/{sid}/cancel", headers=h, timeout=30, json={"reason": "Included in the agency page"})
        if r.status_code != 422:  # 422: ended already
            r.raise_for_status()
        fs.set(f"archiveSubs/{slug}", {"checked": now - dt.timedelta(days=1)})  # checked again right away
        return
    body = f"{slug} hat den Agenturbereich gebucht und zahlt das Show-Archiv noch als Jahresabo (PayPal {sid}). Bitte das Jahresabo beenden und den Rest erstatten."
    fs.add("mail", {"to": ISR, "kind": "agency-yearly", "t": now, "message": {"subject": "AGENTUR: Archiv-Jahresabo läuft noch", "text": body, "html": f"<p>{html.escape(body)}</p>"}})


def online(fs, paid):
    """Slugs whose page is online: paid (or the test login) and the login not locked by ISR. Locked by
    patreon_logins.py (left the radio, payment declined there) doesn't matter: the agency area is paid on its own."""
    out = []
    for slug in sorted(set(paid) | {TEST}):
        a = fs.get(f"agency/{slug}")
        if not a or not a.get("uid"):
            continue
        acc = fs.get(f"access/{a['uid']}") or {}
        if acc.get("slug") == slug and (not acc.get("disabled") or acc.get("disabledBy") == "patreon"):
            out.append(slug)
    return out


def send_requests(fs, slugs, now):
    sent, dropped, failed, count = 0, 0, 0, {}
    reqs = docs(fs, "agencyRequests")
    for _, r in reqs:
        if r.get("status") == "sent" and when(r.get("sentAt")) and now - when(r["sentAt"]) < dt.timedelta(days=1):
            count[r.get("slug")] = count.get(r.get("slug"), 0) + 1
    for rid, r in reqs:
        try:
            slug, old = r.get("slug"), now - (when(r.get("t")) or now) > dt.timedelta(days=KEEP_DAYS)
            if old or (r.get("status") == "new" and slug not in slugs):
                fs.s.delete(f"{fs.base}/agencyRequests/{rid}", timeout=30).raise_for_status(); dropped += 1
                continue
            if r.get("status") != "new" or count.get(slug, 0) >= MAX_A_DAY:  # over the limit: the next day
                continue
            dj = fs.get(f"access/{fs.get(f'agency/{slug}')['uid']}") or {}
            if not dj.get("email"):
                continue
            # marked first: a mail that fails is reported below, but never goes out twice
            fs.set(f"agencyRequests/{rid}", {"status": "sent", "sentAt": now})
            m = pp.render("agency-request", site=pp.SITE, lang=pp.mail_lang(fs, dj["email"]), name=dj.get("name") or "",
                          **{k: str(r.get(k) or "") for k in ("from", "email", "date", "place", "type", "offer", "message")})
            fs.add("mail", {"to": dj["email"], "kind": "agency-request", "t": now, "from": pp.GUEST_FROM["from"], "replyTo": r["email"], "message": m})
            count[slug] = count.get(slug, 0) + 1; sent += 1
        except Exception as e:  # type only, this log is public
            failed += 1
            print("agency request failed:", type(e).__name__)
    return sent, dropped, failed


def run(s, project):
    fs, now = pp.FS(s, project), dt.datetime.now(dt.timezone.utc)
    conf, checked = fs.get("public/agency") or {}, 0
    if OPEN:
        from paypal_archive import token
        h = token()
        ensure_plans(fs, h, conf)
        checked = check_subs(fs, h, conf, now)
    slugs = online(fs, active_slugs(fs) if OPEN else [])
    new = {"open": OPEN, "player": PLAYER, "slugs": slugs}
    if any(conf.get(k) != v for k, v in new.items()):
        fs.set("public/agency", new)
    sent, dropped, failed = send_requests(fs, slugs, now)
    return f"agency: {len(slugs)} online, {checked} checked, {sent} requests sent, {dropped} deleted" + (f", {failed} failed" if failed else "")
