"""Shop vouchers bought as a gift for a resident (Dragan 27.12.2026). Runs in the calendar sync loop.

The resident sends family or friends their personal link {SITE}gift/?to=<code> (Mission Control, tab "Shop voucher",
resident/gift.js; the code is their refCodes/{code}, the same one as in the Fast-Track link). The giver needs no login:
gift/gift.js shows the gift card (message, photo), stores the finished picture and writes gifts/{id} with status "new" right
before the payment: by card through Stripe (pay "card", client_reference_id = id) or with PayPal (custom_id "gift:" + id).
The id is also the secret code on the card of a surprise. The giver pays exactly the voucher amount, VAT included; ISR bears the
fees of Stripe and PayPal (Dragan 27.12.2026, both forbid a surcharge). run()
1. publishes public/giftShop (amounts, limits, open, shop). OPEN: every resident sees the tab and the gift page works, on its own since
   29.12.2026 (Dragan); shop: the ISR Shop takes orders (merch_orders.OPEN), before that the texts say that it opens soon,
2. checks each new gift with PayPal itself, or takes what stripe_run() found -> status "paid", to = the resident of the link,
3. emails the card to the giver (then their address is taken off the gift, the resident can read it),
4. send: true -> uid = the resident, card by email. A surprise (send: false) gets its uid when the resident enters the code in
   Mission Control (firestore.rules), or when the giver has it emailed after all.
   From uid on the amount counts in wallet/{uid} (referrals.earned_of), next to the Fast-Track credit: it pays for the mini
   shop, push credits and the show archive, and what is left stays there. Prize wheel vouchers are kept apart (merch_orders.py),
5. looks at paid gifts once a day for half a year: refunded -> status "refunded", the credit is gone again.
stripe_run() is the Stripe part: every 5 minutes on the Mac mini (isr-server: merch/run_merch.py gifts), because the Stripe key is in
1Password, vault "ISR Server", never on GitHub. It makes one payment link per amount (public/giftStripe.links; a fixed price nobody
can change), writes the payments it finds to gifts/{id}.stripe and leaves a sign of life in public/giftStripe.seen. Without one
from the last three hours, or without the key, the page offers PayPal only.
Gift money is never paid out in cash (referrals.refundable). paypal_donations.py leaves these payments out.
The log of the sync job is public: never print names."""
import datetime as dt, html, os, re, secrets
from urllib.parse import quote
import requests
import paypal_donations as pp

AMOUNTS = [35, 50, 75, 100, 150]  # euros (Dragan 27.12.2026), or any whole amount from MIN to MAX (same limits in firestore.rules)
MIN, MAX = 35, 500
OPEN = True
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
            f"Zahlung: {'Stripe ' + str((g.get('stripe') or {}).get('pi')) if g.get('pay') == 'card' else 'PayPal ' + str(g.get('order'))}\nGutschein: {gid}\nProblem: {text}\n")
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


def obj(path):
    from merch_orders import BUCKET, GCS
    return f"{GCS}/storage/v1/b/{BUCKET}/o/{quote(path, safe='')}"


def card_url(fs, path):
    """Address of the card for the emails, with a new random token."""
    from merch_orders import BUCKET
    token = secrets.token_urlsafe(24)
    fs.s.patch(obj(path), json={"metadata": {"firebaseStorageDownloadTokens": token}}, timeout=30).raise_for_status()
    return f"https://firebasestorage.googleapis.com/v0/b/{BUCKET}/o/{quote(path, safe='')}?alt=media&token={token}"


def send_mail(fs, kind, to, args, now, **head):
    m = pp.render(kind, site=pp.SITE, **args)
    fs.add("mail", {"to": to, "kind": kind, "t": now, **head, "message": {**m, "attachments": [{"filename": "ISR-gift-card.jpg", "path": args["card"]}]}})


def deliver(fs, gid, g, now):
    """Emails and credit of a paid gift, each once. True when the credit of the resident changed."""
    changed, who = False, fs.get(f"refCodes/{g.get('code')}") or {}
    args = {"name": who.get("name") or "", "amount": int(float(g["amount"]))}
    if (g.get("email") or (g.get("send") and not g.get("djMailed"))) and g.get("card") and not g.get("cardUrl"):
        g["cardUrl"] = card_url(fs, g["card"]); fs.set(f"gifts/{gid}", {"cardUrl": g["cardUrl"]})
    if g.get("email"):
        send_mail(fs, "gift-copy", g["email"], {**args, "card": g["cardUrl"], "sent": bool(g.get("send")), "code": "" if g.get("send") else gid,
                                                "lang": g.get("lang") or "en"}, now, **pp.GUEST_FROM)
        fs.set(f"gifts/{gid}", {"email": ""})
    if g.get("send") and not g.get("uid"):
        g["uid"] = g["to"]; fs.set(f"gifts/{gid}", {"uid": g["to"]})
    if g.get("uid") and not g.get("counted"):
        from activity_log import log as act
        fs.set(f"gifts/{gid}", {"counted": True}); changed = True
        act(fs, "merch", f"Geschenkgutschein über {args['amount']} € erhalten" + (f" von {g['from']}" if g.get("from") else ""), uid=g["uid"],
            slug=who.get("slug"), name=who.get("name"), ref=f"gifts/{gid}")
    if g.get("send") and not g.get("djMailed"):
        import merch_orders
        email = (fs.get(f"access/{g['to']}") or {}).get("email")
        if email:
            send_mail(fs, "gift", email, {**args, "card": g["cardUrl"], "from": g.get("from") or "", "message": g.get("message") or "", "shop": merch_orders.OPEN,
                                          "lang": pp.mail_lang(fs, email)}, now)
        fs.set(f"gifts/{gid}", {"djMailed": True})
    return changed


def card_paid(g, amount):
    p = g.get("stripe") or {}
    if not p.get("paid"):
        return "wait"
    return "ok" if p.get("currency") == "eur" and int(float(p["amount"])) == amount * 100 else f"wrong amount {p.get('amount')} {p.get('currency')}"


def alive(fs, now):
    seen = when((fs.get("public/giftStripe") or {}).get("seen"))
    return bool(seen and now - seen < dt.timedelta(hours=1))


def run(s, project):
    client = os.environ.get("PAYPAL_CLIENT_ID", "").strip()
    if not client or not os.environ.get("PAYPAL_SECRET"):
        return "gifts: no PayPal access"
    import merch_orders
    from paypal_push import all_docs, check_order, token
    fs, now, h = pp.FS(s, project), dt.datetime.now(dt.timezone.utc), None
    shop = {"clientId": client, "open": OPEN, "shop": merch_orders.OPEN, "amounts": AMOUNTS, "min": MIN, "max": MAX}
    if (fs.get("public/giftShop") or {}).get("rev") != (rev := merch_orders._rev(shop)):
        fs.set("public/giftShop", {**shop, "rev": rev}, merge=False)
    paid = back = failed = 0
    changed = False
    for gid, g in all_docs(fs, "gifts"):
        try:
            amount = int(float(g.get("amount") or 0))
            if g.get("status") == "new":
                card = g.get("pay") == "card"
                if card:
                    res = card_paid(g, amount)
                else:
                    h = h or token()
                    res = check_order(h, g.get("order"), gid, "gift:", f"{amount:.2f}")
                if res == "wait" or res == "unknown order" or res.startswith("not paid"):
                    if now - (when(g.get("t")) or now) > dt.timedelta(days=3) \
                            and (not card or alive(fs, now)):  # never paid: picture and address are deleted
                        r = fs.s.delete(obj(g.get("card") or "-"), timeout=30)
                        if r.status_code != 404:
                            r.raise_for_status()
                        fs.s.delete(f"{fs.base}/gifts/{gid}", timeout=30).raise_for_status()
                    continue
                to = fs.get(f"refCodes/{g.get('code')}") or {}
                if res == "ok" and not (MIN <= amount <= MAX or amount == TEST_AMOUNT and to.get("slug") == "isr-test"):
                    res = f"unknown amount {amount}"
                if res == "ok" and not to.get("uid"):
                    res = "no resident for this link"
                if res != "ok":
                    problem(fs, gid, g, f"Zahlung lässt sich nicht einbuchen: {res}", now); continue
                new = {"status": "paid", "to": to["uid"], "capture": "" if card else capture_of(h, g["order"]), "paidAt": now, "checked": now, "problem": ""}
                fs.set(f"gifts/{gid}", new); g.update(new)
                paid += 1
            if g.get("status") == "paid":
                changed = deliver(fs, gid, g, now) or changed
            if g.get("status") == "paid" and (g.get("stripe") or {}).get("refunded"):
                fs.set(f"gifts/{gid}", {"status": "refunded"}); g["status"] = "refunded"
                back += 1; changed = True
            if g.get("status") == "paid" and g.get("capture") and now - (when(g.get("checked")) or now) > dt.timedelta(days=1) \
                    and now - (when(g.get("paidAt")) or now) < dt.timedelta(days=180):
                h = h or token()
                gone = refunded(h, g["capture"])
                fs.set(f"gifts/{gid}", {"checked": now, **({"status": "refunded"} if gone else {})})
                back += gone; changed = changed or gone
        except Exception as e:  # one gift must not hold up the others; type only, this log is public
            failed += 1
            print("gift failed:", type(e).__name__)
    if changed:
        import referrals
        referrals.write_wallets(fs)
    return f"gifts: {paid} paid, {back} refunded" + (f", {failed} to try again" if failed else "")



def stripe(key, method, path, idem=None, **data):
    r = requests.request(method, f"https://api.stripe.com/v1/{path}", auth=(key, ""), timeout=30, **({"params": data} if method == "GET" else {"data": data}),
                         headers={"Idempotency-Key": idem} if idem else {})
    if not r.ok:  # Stripe's code only, its message can repeat what was sent
        raise RuntimeError(f"Stripe {r.status_code} {(r.json().get('error') or {}).get('code') or (r.json().get('error') or {}).get('type')}")
    return r.json()


def make_links(fs, key, links, most=150):
    """One payment link per amount, the usual amounts first; the rest over the next runs."""
    todo = [a for a in [TEST_AMOUNT, *AMOUNTS, *range(MIN, MAX + 1)] if str(a) not in links]
    if not todo:
        return
    product = "isr-gift-voucher"
    if not links:
        try:
            stripe(key, "GET", f"products/{product}")
        except RuntimeError:
            stripe(key, "POST", "products", id=product, name="ISR shop voucher")
    try:
        for a in list(dict.fromkeys(todo))[:most]:
            price = stripe(key, "POST", "prices", f"gift-price-{a}", product=product, currency="eur", unit_amount=a * 100, tax_behavior="inclusive")
            links[str(a)] = stripe(key, "POST", "payment_links", f"gift-link-{a}", **{
                "line_items[0][price]": price["id"], "line_items[0][quantity]": 1, "payment_method_types[0]": "card", "metadata[kind]": "gift",
                "after_completion[type]": "redirect", "after_completion[redirect][url]": f"{pp.SITE}gift/?paid=1"})["url"]
    finally:
        fs.set("public/giftStripe", {"links": links})


def stripe_run(s, project, key):
    """Mac mini, every 5 minutes: payment links, new payments and refunds. The credit and the emails are run()'s part."""
    from paypal_push import all_docs
    fs, now = pp.FS(s, project), dt.datetime.now(dt.timezone.utc)
    paid, after = 0, {}
    while True:
        page = stripe(key, "GET", "checkout/sessions", status="complete", limit=100, **{"created[gte]": int((now - dt.timedelta(days=7)).timestamp())}, **after)
        for x in page["data"]:
            gid = x.get("client_reference_id") or ""
            if (x.get("metadata") or {}).get("kind") != "gift" or not re.fullmatch(r"ISR(-[A-Z2-9]{4}){3}", gid) or x.get("payment_status") != "paid":
                continue
            g = fs.get(f"gifts/{gid}")
            if not g or g.get("pay") != "card":
                continue
            old = g.get("stripe") or {}
            if not old:
                fs.set(f"gifts/{gid}", {"stripe": {"session": x["id"], "pi": x["payment_intent"], "amount": x["amount_total"], "currency": x["currency"], "paid": True}})
                paid += 1
            elif old.get("session") != x["id"]:
                problem(fs, gid, g, f"doppelt bezahlt, zweite Zahlung {x['payment_intent']} bitte erstatten", now)
        if not page.get("has_more"):
            break
        after = {"starting_after": page["data"][-1]["id"]}
    for gid, g in all_docs(fs, "gifts"):
        p = g.get("stripe") or {}
        if g.get("status") == "paid" and p.get("pi") and not p.get("refunded") and now - (when(g.get("paidAt")) or now) < dt.timedelta(days=180) \
                and now - (when(g.get("checked")) or now) > dt.timedelta(days=1):
            charge = stripe(key, "GET", f"payment_intents/{p['pi']}", **{"expand[0]": "latest_charge"}).get("latest_charge") or {}
            if charge.get("disputed"):
                problem(fs, gid, g, "Kartenzahlung wird bei Stripe angefochten", now)
            fs.set(f"gifts/{gid}", {"checked": now, **({"stripe": {**p, "refunded": True}} if charge.get("refunded") else {})})
    links = dict((fs.get("public/giftStripe") or {}).get("links") or {})
    make_links(fs, key, links)
    fs.set("public/giftStripe", {"seen": now})
    return f"gifts by card: {paid} paid, {len(links)} links"


if __name__ == "__main__":  # Mac mini (isr-server: merch/run_merch.py gifts), keys from 1Password
    import json
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account
    info = json.loads(os.environ["GCP_SA_KEY"])
    cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
    print(stripe_run(AuthorizedSession(cr), info["project_id"], "".join(os.environ["STRIPE_API_KEY"].split())))
