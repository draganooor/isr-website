"""Push messages booked in Mission Control (tab "Push Message", Dragan 15.12.2026). Runs in the calendar sync loop.

The resident picks one of their coming shows (upcoming.json, built from the Google Calendar), writes the text (max 140
characters, sent exactly as written) and pays PRICE EUR with PayPal, or uses a push won on the prize wheel.
resident/app.js keeps it in pushes/<slug>_<YYYYMMDDHH> with the PayPal order id ("order") or the prize ticket ("spin").

This script
1. checks the order with PayPal itself (completed, PRICE EUR, custom_id = "push:" + document id), or the prize ticket
   (the resident's own, prize "push", spun, not used yet; the ticket is then marked done),
2. sets status "paid" (Mission Control shows the confirmation) and
3. mails ISR (info@) the booking: show start (Ibiza time), DJ, Instagram handle and the text. The half-hourly Instagram
   DM round reads that mail in the ISR mailbox and schedules the push in the Radio King app for the show start (calendar
   = law), then sets status "scheduled" on the admin page (tab "Push").
paypal_donations.py leaves these payments out: they are not donations."""
import datetime as dt, html, json, os
from zoneinfo import ZoneInfo
import requests
import paypal_donations as pp

PRICE = "12.00"   # same as the Stripe link so far (Dragan, 13.12.2026)
ISR = "info@ibizastardustradio.com"
IBIZA = ZoneInfo("Europe/Madrid")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def token():
    cid, secret = os.environ.get("PAYPAL_CLIENT_ID", "").strip(), os.environ.get("PAYPAL_SECRET", "").strip()
    r = requests.post(f"{pp.PP}/v1/oauth2/token", auth=(cid, secret), data={"grant_type": "client_credentials"}, timeout=30)
    r.raise_for_status()
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def check_order(h, oid, pid):
    """'ok', 'wait' (not captured yet) or a reason why it doesn't count."""
    r = requests.get(f"{pp.PP}/v2/checkout/orders/{oid}", headers=h, timeout=30)
    if r.status_code == 404:
        return "unknown order"
    r.raise_for_status(); j = r.json()
    pu = (j.get("purchase_units") or [{}])[0]
    if (pu.get("custom_id") or "") != "push:" + pid:
        return "order of another booking"
    amt = pu.get("amount") or {}
    if amt.get("currency_code") != "EUR" or float(amt.get("value") or 0) < float(PRICE):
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
    return any(x.get("date") == date and int(x.get("hour", -1)) == hour for x in cb.get("items") or [])


def run(s, project):
    if not os.environ.get("PAYPAL_CLIENT_ID") or not os.environ.get("PAYPAL_SECRET"):
        return "push: no PayPal access"
    fs = pp.FS(s, project)
    todo = [(pid, p) for pid, p in fs.query("pushes", "status", "new") if p.get("order") or p.get("spin")]
    if not todo:
        return "push: nothing new"
    up, ig = latest("upcoming.json"), latest("residents-instagram.json")
    now, h, paid = dt.datetime.now(dt.timezone.utc), None, 0
    for pid, p in todo:
        if p.get("order"):
            h = h or token()
            res, how = check_order(h, p["order"], pid), f"PayPal {PRICE} €, Order {p['order']}"
        else:
            res, how = check_spin(fs, p["spin"], p.get("uid")), "Glücksrad-Gewinn"
        if res == "wait":
            continue
        if res != "ok":
            if p.get("problem") != res:
                fs.set(f"pushes/{pid}", {"problem": res, "checked": now})
            continue
        if p.get("spin"):
            fs.set(f"spins/{p['spin']}", {"status": "done", "pushId": pid, "doneAt": now})
        in_cal = in_calendar(fs, p, up)
        fs.set(f"pushes/{pid}", {"status": "paid", "paidAt": now, "how": "prize" if p.get("spin") else "paypal",
                                 "inCalendar": in_cal, "problem": ""})
        fs.add("mail", {**mail(p, pid, ig.get(p.get("slug")), how, in_cal), "t": now})
        paid += 1
    return f"push: {paid} booked"
