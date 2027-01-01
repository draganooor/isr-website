"""Show archive as a PayPal subscription (Dragan, 13.12.2026): €10 a month, booked in the resident area (tab "Your Show
Archive"). Runs in the calendar sync loop (sync_calendar.py).

1. Plan: the first run creates a PayPal product and a monthly plan (PRICE EUR) and a yearly plan (PRICE_YEAR EUR, 2 months free) with ISR's PayPal REST app and keeps
   their ids in public/paypalArchive (with the app's client id, which is public anyway: the PayPal button needs it).
   When PRICE / PRICE_YEAR change, new plans are made for new bookings; older ones keep running for those who booked them.
2. The resident page shows PayPal's subscribe button with that plan and the resident's slug as custom_id. After the
   approval the page writes archiveSubs/{slug} {uid, slug, sub}. This script checks every such subscription with
   PayPal itself (plan, custom_id = slug, status) and keeps the result on the document ("status", "active").
3. private/archivePaid lists the slugs with an active subscription; mixcloud_archive.py gives them ALL their shows
   (not only the latest 3). When the subscription ends, the archive goes back to normal (nothing is deleted).
4. The two highest residencies (Patreon tiers EMERGING TALENT and RISING STAR, Dragan 19.12.2026) include the archive:
   every unlocked login on such a tier (access/{uid}.tier, kept by patreon_logins.py) is added to private/archivePaid.
5. paypal_donations.py leaves the payments of these subscriptions out: they are not donations."""
import datetime as dt, json, os, re
import requests
import paypal_donations as pp

PRICE = "9.90"        # Dragan, 13.12.2026
PRICE_YEAR = "99.00"  # 12 months for the price of 10
TAX = "19"            # VAT on top of the prices, added by PayPal at checkout (Dragan, 13.12.2026)
ARCHIVE_TIERS = re.compile(r"^(EMERGING TALENT|RISING STAR)\b", re.I)  # residencies with the archive included
CHECK_MINUTES = 60   # an active subscription is checked again after this long; new ones right away


def token():
    cid, secret = os.environ.get("PAYPAL_CLIENT_ID", "").strip(), os.environ.get("PAYPAL_SECRET", "").strip()
    r = requests.post(f"{pp.PP}/v1/oauth2/token", auth=(cid, secret), data={"grant_type": "client_credentials"}, timeout=30)
    r.raise_for_status()
    return {"Authorization": "Bearer " + r.json()["access_token"], "Content-Type": "application/json"}


def make_plan(fs, h, conf, unit, price, label):
    prod = conf.get("productId")
    if not prod:
        r = requests.post(f"{pp.PP}/v1/catalogs/products", headers=h, timeout=30, json={
            "name": "ISR Show Archive", "description": "All your shows as a podcast on your Ibiza Stardust Radio resident page",
            "type": "SERVICE", "category": "SOFTWARE"})
        r.raise_for_status(); prod = conf["productId"] = r.json()["id"]
        fs.set("public/paypalArchive", {"productId": prod})
    r = requests.post(f"{pp.PP}/v1/billing/plans", headers=h, timeout=30, json={
        "product_id": prod, "name": f"ISR Show Archive ({label})", "status": "ACTIVE",
        "description": f"All your shows on your resident page, {label}",
        "billing_cycles": [{"frequency": {"interval_unit": unit, "interval_count": 1}, "tenure_type": "REGULAR",
                            "sequence": 1, "total_cycles": 0,
                            "pricing_scheme": {"fixed_price": {"value": price, "currency_code": "EUR"}}}],
        "payment_preferences": {"auto_bill_outstanding": True, "payment_failure_threshold": 1},
        "taxes": {"percentage": TAX, "inclusive": False}})
    r.raise_for_status()
    return r.json()["id"]


def ensure_plan(fs, h):
    """Monthly plan (planId, PRICE) and yearly plan (planYearId, PRICE_YEAR: 2 months free, Dragan 13.12.2026)."""
    conf = fs.get("public/paypalArchive") or {}
    cid = os.environ.get("PAYPAL_CLIENT_ID", "").strip()
    for field, pfield, unit, price, label in (("planId", "price", "MONTH", PRICE, "monthly"),
                                              ("planYearId", "priceYear", "YEAR", PRICE_YEAR, "yearly")):
        # new price or VAT: a new plan for new bookings; subscriptions of the old plan keep running (still listed in "plans")
        if not conf.get(field) or conf.get(pfield) != price or conf.get("tax") != TAX:
            plan = make_plan(fs, h, conf, unit, price, label)
            conf[field] = plan; conf["plans"] = (conf.get("plans") or []) + [plan]
            fs.set("public/paypalArchive", {field: plan, pfield: price, "plans": conf["plans"]})
    if conf.get("clientId") != cid or conf.get("tax") != TAX:
        fs.set("public/paypalArchive", {"clientId": cid, "tax": TAX})


def subs(fs):
    r = fs.s.get(f"{fs.base}/archiveSubs", params={"pageSize": 300}, timeout=30)
    r.raise_for_status()
    return [(d["name"].rsplit("/", 1)[1], {k: pp._val(v) for k, v in d.get("fields", {}).items()})
            for d in r.json().get("documents", [])]


def plan_ids(fs):
    conf = fs.get("public/paypalArchive") or {}
    return set(conf.get("plans") or []) | {conf[k] for k in ("planId", "planYearId") if conf.get(k)}


def tier_slugs(fs):
    """Slugs of unlocked resident logins on a residency that includes the archive."""
    out, token = [], None
    while True:
        r = fs.s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            a = {k: pp._val(v) for k, v in d.get("fields", {}).items()}
            if a.get("slug") and not a.get("disabled") and not a.get("test") and a.get("role", "resident") == "resident" and ARCHIVE_TIERS.match(a.get("tier") or ""):
                out.append(a["slug"])
        token = j.get("nextPageToken")
        if not token:
            return out


def run(s, project):
    if not os.environ.get("PAYPAL_CLIENT_ID") or not os.environ.get("PAYPAL_SECRET"):
        return "paypal archive: no PayPal access"
    fs = pp.FS(s, project)
    h = token()
    ensure_plan(fs, h)
    plans, now = plan_ids(fs), dt.datetime.now(dt.timezone.utc)
    active, checked = [], 0
    for slug, d in subs(fs):
        sid = (d.get("sub") or "").strip()
        last = d.get("checked") or ""
        fresh = last and d.get("checkedSub") == sid and now - dt.datetime.fromisoformat(last.replace("Z", "+00:00")) < dt.timedelta(minutes=CHECK_MINUTES)
        if fresh:
            if d.get("active"):
                active.append(slug)
            continue
        ok, status = False, "missing"
        if sid:
            r = requests.get(f"{pp.PP}/v1/billing/subscriptions/{sid}", headers=h, timeout=30)
            if r.status_code == 404:
                status = "unknown"
            else:
                r.raise_for_status(); j = r.json()
                status = j.get("status") or "?"
                ok = status == "ACTIVE" and j.get("plan_id") in plans and (j.get("custom_id") or "") == slug
                if status == "ACTIVE" and not ok:
                    status = "ACTIVE (wrong plan or resident)"
        fs.set(f"archiveSubs/{slug}", {"status": status, "active": ok, "checked": now, "checkedSub": sid})
        checked += 1
        if ok:
            active.append(slug)
    active += tier_slugs(fs)
    try:  # the agency area includes the show archive (agency.py)
        import agency
        active += agency.active_slugs(fs)
    except Exception as e:
        print("agency subscriptions not readable:", type(e).__name__)
    try:  # show archive paid with the Fast-Track credit (scripts/referrals.py, walletArchive)
        import referrals
        active += referrals.archive_slugs(fs, now)
    except Exception as e:
        print("archive paid with credit not readable:", e)
    active = sorted(set(active))
    old = fs.get("private/archivePaid") or {}
    if json.loads(old.get("data") or "[]") != active:
        fs.set("private/archivePaid", {"data": json.dumps(active), "t": now})
    return f"paypal archive: {len(active)} active, {checked} checked"
