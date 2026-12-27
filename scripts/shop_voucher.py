"""Shop vouchers won on the prize wheel (€10 "shop", €15 "shop15"; Dragan 16.12.2026). Runs in the calendar sync loop.

Spreadshirt can't make single codes for a Spreadshop, so ISR gives its own voucher: the winner orders anything in our
shop, then enters order number, order total and PayPal address in Mission Control (spins/{id}.claim, once,
firestore.rules). This script refunds min(voucher value, order total) with a PayPal payout:
- sender_batch_id "isrvoucher-<spin id>": PayPal refuses a second batch with the same id, so a spin is never paid twice,
- writes spins/{id}.payout {batch, amount, status} and status "done"; problems go to spins/{id}.problem (admin tab
  Glücksrad shows them),
- test spins (admin) are never paid out,
- in the mini shop the vouchers are credit (merch_orders.py): one already used there is not refunded here as well.
Needs PayPal "Payouts" on the business account; without it PayPal answers 403 and the problem shows in the admin."""
import datetime as dt, os
import requests
import paypal_donations as pp

VALUE = {"shop": 10.0, "shop15": 15.0, "shop5": 5.0, "shop10": 10.0}  # shop5/shop10 since 17.12.2026 (Dragan), the others for earlier wins
PP = pp.PP


def token():
    cid, secret = os.environ.get("PAYPAL_CLIENT_ID", "").strip(), os.environ.get("PAYPAL_SECRET", "").strip()
    r = requests.post(f"{PP}/v1/oauth2/token", auth=(cid, secret), data={"grant_type": "client_credentials"}, timeout=30)
    r.raise_for_status()
    return {"Authorization": "Bearer " + r.json()["access_token"], "Content-Type": "application/json"}


def amount(prize, claim):
    try:
        total = float(str(claim.get("total", "0")).replace(",", "."))
    except ValueError:
        return 0.0
    return round(max(0.0, min(VALUE[prize], total)), 2)


def pay(h, sid, x):
    a = amount(x["prize"], x["claim"])
    if a <= 0:
        return None, "Bestellwert fehlt oder ist 0"
    batch = f"isrvoucher-{sid}"
    body = {"sender_batch_header": {"sender_batch_id": batch, "email_subject": "Your ISR shop voucher",
                                    "email_message": "Ibiza Stardust Radio: refund of your shop voucher from the prize wheel. Enjoy your merch!"},
            "items": [{"recipient_type": "EMAIL", "receiver": x["claim"]["paypal"], "sender_item_id": sid,
                       "amount": {"value": f"{a:.2f}", "currency": "EUR"},
                       "note": f"ISR prize wheel: shop voucher, order {x['claim'].get('order', '')}"}]}
    r = requests.post(f"{PP}/v1/payments/payouts", headers=h, json=body, timeout=30)
    if r.status_code in (200, 201):
        return {"batch": r.json()["batch_header"]["payout_batch_id"], "amount": a, "status": "sent"}, ""
    j = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if j.get("name") == "DUPLICATE_REQUEST_ID" or "SENDER_BATCH_ID_ALREADY_USED" in r.text:
        return {"batch": batch, "amount": a, "status": "sent"}, ""  # paid before, only the note got lost
    if r.status_code in (401, 403):
        return None, "PayPal-Auszahlungen (Payouts) sind für das Konto nicht freigeschaltet"
    return None, f"PayPal {r.status_code}: {j.get('message') or r.text[:200]}"


def run(s, project):
    if not os.environ.get("PAYPAL_CLIENT_ID") or not os.environ.get("PAYPAL_SECRET"):
        return "shop vouchers: no PayPal access"
    fs, h, now, n = pp.FS(s, project), None, dt.datetime.now(dt.timezone.utc), 0
    for prize in VALUE:
        for sid, x in fs.query("spins", "prize", prize):
            if not x.get("spun") or not isinstance(x.get("claim"), dict) or x.get("payout"):
                continue
            code = x.get("code") or "ISR-" + sid[:6].upper()
            if x.get("test"):
                if x.get("problem") != "Test: keine Auszahlung":
                    fs.set(f"spins/{sid}", {"problem": "Test: keine Auszahlung", "code": code})
                continue
            from merch_orders import vouchers_left
            if vouchers_left(fs, x.get("uid"), fs.query("merchOrders", "uid", x.get("uid"))) < 0:
                if x.get("problem") != "Schon als Guthaben im neuen Shop benutzt":
                    fs.set(f"spins/{sid}", {"problem": "Schon als Guthaben im neuen Shop benutzt", "code": code, "checked": now})
                continue
            h = h or token()
            payout, problem = pay(h, sid, x)
            if payout:
                fs.set(f"spins/{sid}", {"payout": payout, "code": code, "status": "done", "doneAt": now, "problem": ""}); n += 1
            elif x.get("problem") != problem:
                fs.set(f"spins/{sid}", {"problem": problem, "code": code, "checked": now})
    return f"shop vouchers: {n} refunded"
