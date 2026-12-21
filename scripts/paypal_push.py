"""Push messages booked in Mission Control (tab "Push Message", Dragan 15.12.2026). Runs in the calendar sync loop.

Credits (Dragan, 15.12.2026): the resident buys credits with PayPal, 1 push (PACKS["1"]) or a pack of 10 (PACKS["10"]),
kept in pushBuys/{id} with the PayPal order id (custom_id "pushbuy:" + id). A push won on the prize wheel is one extra
"free credit". To book, the resident picks one of their coming shows, writes the text (max 140 characters, sent exactly
as written) and uses 1 credit: pushes/<slug>_<YYYYMMDDHH> with credit: true.

This script
1. checks every new purchase with PayPal itself (completed, the pack's price in EUR, custom_id) and sets it "paid",
2. books new pushes when a credit is left (free credits first; status "paid", how "free" or "credit"), else marks them
   "no credit left"; older bookings paid directly (order) or with a prize ticket (spin, before the credits) still work,
   Emerging Talent and Rising Star get one paid credit per paid month on top (tierPush/{id}, patreon_logins.tier_push),
3. keeps the balance in pushCredits/{uid} {paid, free} (Mission Control shows it; only this script writes it),
4. mails ISR (info@) each booking: show start (Ibiza time), DJ, Instagram handle and the text. The half-hourly Instagram
   DM round reads that mail in the ISR mailbox and schedules the push in the Radio King app for the show start (calendar
   = law), then sets status "scheduled" on the admin page (tab "Push").
paypal_donations.py leaves these payments out: they are not donations."""
import datetime as dt, html, json, os
from zoneinfo import ZoneInfo
import requests
import paypal_donations as pp

PRICE = "12.00"   # direct payment of one push before the credits (PR 285), only for bookings still in flight
PACKS = {"1": "11.90", "10": "99.00"}   # credits: 1 push or a pack of 10 (Dragan, 15.12.2026)
ISR = "info@ibizastardustradio.com"
IBIZA = ZoneInfo("Europe/Madrid")
NEXT_MONTH_FROM = "2026-12-19T07:00:00"  # prize-wheel pushes won from then on count from the next month (Dragan 19.12.2026)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def token():
    cid, secret = os.environ.get("PAYPAL_CLIENT_ID", "").strip(), os.environ.get("PAYPAL_SECRET", "").strip()
    r = requests.post(f"{pp.PP}/v1/oauth2/token", auth=(cid, secret), data={"grant_type": "client_credentials"}, timeout=30)
    r.raise_for_status()
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def check_order(h, oid, pid, prefix="push:", price=PRICE):
    """'ok', 'wait' (not captured yet) or a reason why it doesn't count."""
    r = requests.get(f"{pp.PP}/v2/checkout/orders/{oid}", headers=h, timeout=30)
    if r.status_code == 404:
        return "unknown order"
    r.raise_for_status(); j = r.json()
    pu = (j.get("purchase_units") or [{}])[0]
    if (pu.get("custom_id") or "") != prefix + pid:
        return "order of another booking"
    amt = pu.get("amount") or {}
    if amt.get("currency_code") != "EUR" or float(amt.get("value") or 0) < float(price) - 0.001:
        return f"wrong amount {amt.get('value')} {amt.get('currency_code')}"
    caps = (pu.get("payments") or {}).get("captures") or []
    if j.get("status") == "COMPLETED" and any(c.get("status") == "COMPLETED" for c in caps):
        return "ok"
    if any(c.get("status") == "PENDING" for c in caps) or j.get("status") in ("APPROVED", "CREATED", "SAVED", "PAYER_ACTION_REQUIRED"):
        return "wait"
    return "not paid (" + (j.get("status") or "?") + ")"


def check_spin(fs, sid, uid):
    sp = fs.get(f"spins/{sid}")
    if not sp or sp.get("uid") != uid or sp.get("prize") != "push" or not sp.get("spun"):
        return "no push prize of this resident"
    if sp.get("status") == "done" or sp.get("pushId"):
        return "prize already used"
    return "ok"


def when(start):
    d = dt.datetime.fromisoformat(start).astimezone(IBIZA)
    return d, d.strftime("%a %d.%m.%Y %H:%M")


def mail(p, pid, handle, how, in_cal):
    d, w = when(p["start"])
    utc = d.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    e = html.escape
    warn = "" if in_cal else ("<p style='color:#b00020'><b>Achtung: Diese Show steht nicht mehr im Kalender.</b> "
                              "Bitte den neuen Termin im Kalender suchen (Kalender ist Gesetz) oder beim DJ nachfragen.</p>")
    subject = f"PUSH BOOKED: {p.get('name')} – {w} (Ibiza)"
    text = (f"Push message booked in Mission Control ({how}).\nDJ: {p.get('name')}\nInstagram: @{handle or '?'}\n"
            f"Show start: {w} Ibiza time ({utc} UTC)\nBooking: {pid}\n\nText (1:1, max 140):\n{p.get('text')}\n")
    body = (f"<div style='font:15px/22px Helvetica,Arial,sans-serif;color:#222'><p>Push-Nachricht in Mission Control gebucht ({e(how)}).</p>{warn}"
            f"<p>DJ: <b>{e(p.get('name') or '')}</b><br>Instagram: @{e(handle or '?')}<br>Showstart: <b>{e(w)} Ibiza-Zeit</b> ({utc} UTC)"
            f"<br>Buchung: {e(pid)}</p><p>Text (1:1, max. 140 Zeichen):</p><pre style='white-space:pre-wrap;font:inherit;"
            f"background:#f4f4f4;padding:10px'>{e(p.get('text') or '')}</pre><p>Einplanen in der Radio-King-App zum Showstart, "
            f"danach im Admin (Tab Push) auf „Eingeplant ✓“.</p></div>")
    return {"to": ISR, "kind": "push-booked", "message": {"subject": subject, "text": text, "html": body}}


def latest(name):
    """The file as it is on main right now (the sync job's checkout can be hours old), else the local copy."""
    try:
        r = requests.get(f"https://raw.githubusercontent.com/draganooor/isr-website/main/{name}", timeout=30)
        r.raise_for_status(); return r.json()
    except Exception:
        try:
            return json.load(open(os.path.join(ROOT, name), encoding="utf-8"))
        except Exception:
            return {}


def in_calendar(fs, p, up):
    """The show is still in the calendar: upcoming.json (hourly), or right now in the resident's own bookings
    (slots/<date>_<HH>) or the calendar bookings the sync keeps for them (calbook/<uid>)."""
    start = dt.datetime.fromisoformat(p["start"])
    if any(dt.datetime.fromisoformat(x["start"]) == start for x in up.get(p.get("slug"), [])):
        return True
    d = start.astimezone(IBIZA); date, hour = d.strftime("%Y-%m-%d"), d.hour
    sl = fs.get(f"slots/{date}_{hour:02d}")
    if sl and sl.get("uid") == p.get("uid"):
        return True
    cb = fs.get(f"calbook/{p.get('uid')}") or {}
    if any(x.get("date") == date and int(x.get("hour", -1)) == hour for x in cb.get("items") or []):
        return True
    # guest DJs (resident/guest.js): their guest / Supporter booking, by key or by the air date the calendar sync found
    a = fs.get(f"access/{p.get('uid')}") or {}
    if a.get("role") == "guest":
        if sl and sl.get("guestKey") and sl.get("guestKey") == a.get("bookKey"):
            return True
        g = fs.get(f"guests/{a.get('gid')}") or {} if a.get("gid") else {}
        if sl and sl.get("guestKey") and sl.get("guestKey") in (g.get("bookKey"), g.get("supporterKey")):
            return True
        return g.get("airDate") == date and str(g.get("airTime") or "")[:2] == f"{hour:02d}"
    return False


def all_docs(fs, coll):
    out, tok = [], None
    while True:
        params = {"pageSize": 300, **({"pageToken": tok} if tok else {})}
        r = fs.s.get(f"{fs.base}/{coll}", params=params, timeout=30)
        if r.status_code == 404:
            return out
        r.raise_for_status(); j = r.json()
        out += [(d["name"].rsplit("/", 1)[1], {k: pp._val(v) for k, v in d.get("fields", {}).items()}) for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok:
            return out


def run(s, project):
    if not os.environ.get("PAYPAL_CLIENT_ID") or not os.environ.get("PAYPAL_SECRET"):
        return "push: no PayPal access"
    fs = pp.FS(s, project)
    shop = fs.get("public/pushShop") or {}
    if shop.get("packs") != PACKS:
        fs.set("public/pushShop", {"packs": PACKS})
    now, h = dt.datetime.now(dt.timezone.utc), None
    # 0. push credits and ISR Shop orders paid with the Fast-Track credit (scripts/referrals.py, Dragan 20.12.2026)
    try:
        import referrals
        print(referrals.spend(fs, token))
    except Exception as e:
        print("wallet failed:", e)
    # 1. purchases
    buys, bought = all_docs(fs, "pushBuys"), 0
    for bid, b in buys:
        if b.get("status") != "new" or not b.get("order"):
            continue
        price = PACKS.get(str(int(b.get("pack") or 0)))
        if not price:
            res = "unknown pack"
        else:
            h = h or token()
            res = check_order(h, b["order"], bid, "pushbuy:", price)
        if res == "wait":
            continue
        if res == "ok":
            b["status"] = "paid"; bought += 1
            fs.set(f"pushBuys/{bid}", {"status": "paid", "paidAt": now, "problem": ""})
        elif b.get("problem") != res:
            fs.set(f"pushBuys/{bid}", {"problem": res, "checked": now})
    # 2. balances: paid credits, free credits (prize wheel), used ones
    pushes = all_docs(fs, "pushes")
    spins = [(i, x) for i, x in fs.query("spins", "prize", "push") if x.get("spun") and not x.get("test")]
    bal = {}
    def acct(uid):
        return bal.setdefault(uid, {"paid": 0, "free": 0})
    for _, b in buys:
        if b.get("status") == "paid":
            acct(b.get("uid"))["paid"] += int(b.get("pack") or 0)
    # one push credit per paid month included in the two highest residencies (tierPush, written by patreon_logins.py)
    for _, x in all_docs(fs, "tierPush"):
        acct(x.get("uid"))["paid"] += 1
    this_month = now.astimezone(IBIZA).strftime("%Y-%m")
    for sid, x in spins:
        # won from 19.12.2026 on: usable from the month after the win (Dragan: all prizes but the shop vouchers)
        at = str(x.get("spunAt") or "")
        if at >= NEXT_MONTH_FROM and at[:7] >= this_month:
            continue
        acct(x.get("uid"))["free"] += 1
        if x.get("status") != "done":  # credited automatically, nothing left to do for ISR
            fs.set(f"spins/{sid}", {"status": "done", "credited": True, "doneAt": now})
    for _, p in pushes:
        if p.get("status") in ("paid", "scheduled"):
            if p.get("how") in ("free", "prize"):
                acct(p.get("uid"))["free"] -= 1
            elif p.get("how") == "credit":
                acct(p.get("uid"))["paid"] -= 1
    # 3. new bookings
    todo = [(pid, p) for pid, p in pushes if p.get("status") == "new" and (p.get("order") or p.get("spin") or p.get("credit"))]
    up = ig = None
    booked = 0
    for pid, p in sorted(todo, key=lambda x: str(x[1].get("t") or "")):
        a = acct(p.get("uid"))
        if p.get("credit"):
            if a["free"] > 0:
                res, how, kind = "ok", "Free Credit (Glücksrad)", "free"; a["free"] -= 1
            elif a["paid"] > 0:
                res, how, kind = "ok", "Credit", "credit"; a["paid"] -= 1
            else:
                res = "no credit left"
        elif p.get("order"):
            h = h or token()
            # guest DJs pay each push once at the 1-push price (Dragan 16.12.2026); old 12 € bookings still pass
            res, how, kind = check_order(h, p["order"], pid, price=PACKS["1"]), f"PayPal {PACKS['1']} € (einmalig), Order {p['order']}", "paypal"
        else:  # prize ticket from before the credits: counts as a free credit
            res, how, kind = check_spin(fs, p["spin"], p.get("uid")), "Glücksrad-Gewinn", "prize"
            if res == "prize already used" and a["free"] > 0:
                res = "ok"
            if res == "ok":
                a["free"] -= 1
        if res == "wait":
            continue
        if res != "ok":
            if p.get("problem") != res:
                fs.set(f"pushes/{pid}", {"problem": res, "checked": now})
            continue
        if up is None:
            up, ig = latest("upcoming.json"), latest("residents-instagram.json")
        in_cal = in_calendar(fs, p, up)
        fs.set(f"pushes/{pid}", {"status": "paid", "paidAt": now, "how": kind, "inCalendar": in_cal, "problem": ""})
        fs.add("mail", {**mail(p, pid, ig.get(p.get("slug")), how, in_cal), "t": now})
        booked += 1
    # 4. balance for Mission Control
    for uid, a in bal.items():
        if not uid:
            continue
        a = {"paid": max(0, a["paid"]), "free": max(0, a["free"])}
        old = fs.get(f"pushCredits/{uid}") or {}
        if old.get("paid") != a["paid"] or old.get("free") != a["free"]:
            fs.set(f"pushCredits/{uid}", {**a, "t": now})
    return f"push: {bought} purchases, {booked} booked"
