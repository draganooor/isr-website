"""Shop vouchers bought as a gift for a resident (Dragan 27.12.2026). Runs in the calendar sync loop.

The resident sends family or friends their personal link {SITE}gift/?to=<code> (Mission Control, tab "Shop voucher",
resident/gift.js; the code is their refCodes/{code}, the same one as in the Fast-Track link). The giver needs no login:
gift/gift.js writes gifts/{id} {code, amount, from, order, status "new"} right before the PayPal payment (custom_id
"gift:" + id). run()
1. publishes public/giftShop {clientId, amounts, open}; open together with the mini shop, before that only the test login
   sees the tab,
2. checks each new gift with PayPal itself -> status "paid" and uid = the resident of the code. The amount counts in
   wallet/{uid} from then on (referrals.earned_of), next to the Fast-Track credit: it pays for the mini shop, push credits
   and the show archive, and what is left stays there. Vouchers won on the prize wheel are kept apart (merch_orders.py),
3. looks at paid gifts once a day for half a year: refunded in PayPal -> status "refunded", the credit is gone again.
Gift money is never paid out in cash (referrals.refundable). paypal_donations.py leaves these payments out.
The log of the sync job is public: never print names."""
import datetime as dt, html, os
import requests
import paypal_donations as pp

AMOUNTS = [35, 50, 75, 100, 150]  # euros (Dragan 27.12.2026), the same list as in firestore.rules
TEST_AMOUNT = 1                   # only for the test login (slug isr-test), to try a real payment
ISR = "info@ibizastardustradio.com"


def when(x):
    return dt.datetime.fromisoformat(str(x).replace("Z", "+00:00")) if x else None


def problem(fs, gid, g, text, now):
    """Keeps the problem with the gift and mails ISR once per text."""
    if g.get("problem") == text:
        return
    fs.set(f"gifts/{gid}", {"problem": text, "checked": now})
    body = (f"Ein Geschenkgutschein braucht einen Blick.\n\nVon: {g.get('from') or '?'}\nBetrag: {g.get('amount')} €\n"
            f"PayPal-Order: {g.get('order')}\nGutschein: {gid}\nProblem: {text}\n")
    fs.add("mail", {"to": ISR, "kind": "gift-problem", "t": now, "message": {
        "subject": "GUTSCHEIN: Geschenk hängt", "text": body, "html": "<p>" + html.escape(body).replace("\n", "<br>") + "</p>"}})


def capture_of(h, oid):
    """Id of the completed payment, needed to see a refund later."""
    r = requests.get(f"{pp.PP}/v2/checkout/orders/{oid}", headers=h, timeout=30); r.raise_for_status()
    caps = ((r.json().get("purchase_units") or [{}])[0].get("payments") or {}).get("captures") or []
    return next((c["id"] for c in caps if c.get("status") == "COMPLETED"), "")


def refunded(h, cap):
    r = requests.get(f"{pp.PP}/v2/payments/captures/{cap}", headers=h, timeout=30); r.raise_for_status()
    return r.json().get("status") == "REFUNDED"


def run(s, project):
    client = os.environ.get("PAYPAL_CLIENT_ID", "").strip()
    if not client or not os.environ.get("PAYPAL_SECRET"):
        return "gifts: no PayPal access"
    import merch_orders
    from activity_log import log as act
    from paypal_push import all_docs, check_order, token
    fs, now, h = pp.FS(s, project), dt.datetime.now(dt.timezone.utc), None
    old = fs.get("public/giftShop") or {}
    if (old.get("clientId"), old.get("open"), [int(float(a)) for a in old.get("amounts") or []]) != (client, merch_orders.OPEN, AMOUNTS):
        fs.set("public/giftShop", {"clientId": client, "open": merch_orders.OPEN, "amounts": AMOUNTS})
    paid = back = failed = 0
    for gid, g in all_docs(fs, "gifts"):
        try:
            amount = int(float(g.get("amount") or 0))
            if g.get("status") == "new":
                h = h or token()
                res = check_order(h, g.get("order"), gid, "gift:", amount)
                if res == "wait" or res == "unknown order" or res.startswith("not paid"):
                    if now - (when(g.get("t")) or now) > dt.timedelta(days=3):  # never paid
                        fs.s.delete(f"{fs.base}/gifts/{gid}", timeout=30).raise_for_status()
                    continue
                to = fs.get(f"refCodes/{g.get('code')}") or {}
                if res == "ok" and not (amount in AMOUNTS or amount == TEST_AMOUNT and to.get("slug") == "isr-test"):
                    res = f"unknown amount {amount}"
                if res == "ok" and not to.get("uid"):
                    res = "no resident for this link"
                if res != "ok":
                    problem(fs, gid, g, f"Zahlung lässt sich nicht einbuchen: {res}", now); continue
                fs.set(f"gifts/{gid}", {"status": "paid", "uid": to["uid"], "capture": capture_of(h, g["order"]), "paidAt": now, "checked": now, "problem": ""})
                act(fs, "merch", f"Geschenkgutschein über {amount} € erhalten" + (f" von {g['from']}" if g.get("from") else ""), uid=to["uid"],
                    slug=to.get("slug"), name=to.get("name"), ref=f"gifts/{gid}")
                paid += 1
            elif g.get("status") == "paid" and g.get("capture") and now - (when(g.get("checked")) or now) > dt.timedelta(days=1) \
                    and now - (when(g.get("paidAt")) or now) < dt.timedelta(days=180):
                h = h or token()
                gone = refunded(h, g["capture"])
                fs.set(f"gifts/{gid}", {"checked": now, **({"status": "refunded"} if gone else {})})
                back += gone
        except Exception as e:  # one gift must not hold up the others; type only, this log is public
            failed += 1
            print("gift failed:", type(e).__name__)
    if paid or back:
        import referrals
        referrals.write_wallets(fs)
    return f"gifts: {paid} paid, {back} refunded" + (f", {failed} to try again" if failed else "")
