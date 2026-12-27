"""Fast-Track invitations of resident DJs and their €25 credit (Dragan 20.12.2026).

How it works
- Every resident has a personal Fast-Track link in Mission Control (tab "Invite a DJ", resident/referral.js):
  {SITE}guest/?ref=<code>. The code is refCodes/{code} {uid, slug, name}, made by Mission Control itself.
- A DJ friend who sends a mix through that link: guests/{gid} gets ref = code and fastTrack = true (guest/app.js,
  firestore.rules). ISR decides about a residency within 3 days (admin tab "Gäste" shows those mixes on top with the
  deadline; a yes sends the resident invitation right away, admin/guests.js).
- Reward: €25 credit for the resident who invited the friend. It shows in their Mission Control as soon as the friend
  is a resident (Patreon), and can be used once the friend has paid the residency for the 3rd time (3 paid months
  since the mix was sent; a yearly payment counts as 12). Once unlocked it stays unlocked.
- No credit for a friend who was a Patreon member before the mix was sent (former residents), nor for inviting
  yourself.
- Reward to choose (Dragan 20.12.2026, his text in Mission Control): once unlocked, the resident picks €25 credit (for
  the show archive, push messages or the merch shop) or €15 cash, sent by PayPal payout (refChoice/{gid}, made once by
  the resident; batch "isrrefcash-<gid>"). Only a credit choice counts in wallet/{uid}.

This script (called by patreon_logins.run every few minutes, with the Patreon members it already has)
1. keeps referrals/{gid} {uid (inviting resident), code, friend (DJ name), status, payments, t, ...}, read-only for
   the inviting resident; status: submitted, declined, accepted, invited, resident, ended, unlocked, before, self,
2. keeps wallet/{uid} {earned, pending, spent, available, refund} (euros), read-only for the resident (write_wallets). Shop
   vouchers received as a gift (gifts.py) are in the same wallet; refund = the part an old ISR Shop order can be refunded from.

spend() (called by paypal_push.run, before it counts the push credits) uses the credit:
- pushBuys/{id} with wallet: true (1 push or a pack of 10 at the normal price): paid from the credit, or status
  "nocredit",
- walletShop/{id} {order, total, paypal}: an ISR Shop order paid with the credit, refunded by PayPal payout up to the
  credit left (batch "isrwallet-<id>", PayPal never pays one batch id twice). Needs PayPal Payouts on the account."""
import datetime as dt, json, os
import requests

REWARD = 25.0      # euros per friend (Dragan 20.12.2026: "machen wir die Belohnung auf 25 €")
CASH = 15.0        # or this much in cash (Dragan 20.12.2026: "€15 in cash, which you can withdraw")
PAYMENTS = 3       # usable once the friend has paid the residency 3 times (3 months)


def _docs(fs, coll):
    out, tok = [], None
    while True:
        r = fs.s.get(f"{fs.base}/{coll}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30)
        if r.status_code == 404:
            return out
        r.raise_for_status(); j = r.json()
        from paypal_donations import _val
        out += [(d["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}) for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok:
            return out


def paid_months(m, since):
    """Months of residency the friend has paid since `since` ("YYYY-MM"): one per month with a paid charge, a yearly
    payment counts as 12."""
    n = len([x for x in m.get("charges") or [] if x >= since])
    return n * (12 if int(m.get("cadence") or 1) >= 12 else 1)


def status_of(g, m, referrer_mail, paying):
    """(status, payments) of one Fast-Track mix. g = guests/{gid}, m = the friend's Patreon member or None."""
    sent = str(g.get("t") or "")[:10]
    if referrer_mail and (g.get("email") or "").strip().lower() == referrer_mail:
        return "self", 0
    if m:
        if (m.get("first") or "9999") < sent:  # on Patreon before the mix was sent: a former resident
            return "before", 0
        n = paid_months(m, sent[:7])
        if n >= PAYMENTS:
            return "unlocked", PAYMENTS
        if n > 0:
            return ("resident" if paying(m) else "ended"), n
        if paying(m):
            return "resident", 0
    st = g.get("status")
    if st == "new":
        return "submitted", 0
    if st == "declined":
        return "declined", 0
    if g.get("residentInviteAt"):
        return "invited", 0
    return "accepted", 0


def run(fs, ms, acc, dry=False):
    from sync_patreon import paying
    from access_requests import mail_key
    codes = dict(_docs(fs, "refCodes"))
    subs = fs.query("guests", "fastTrack", True)
    if not subs:
        write_wallets(fs, dry=dry)
        return "referrals: no Fast-Track mixes yet"
    by_id = {m["id"]: m for m in ms}
    by_mail = {}
    for m in ms:
        if m.get("email"):
            by_mail.setdefault(mail_key(m["email"]), m)
    pid_of_gid = {a["wasGuest"]: a["pid"] for a in acc if isinstance(a.get("wasGuest"), str) and a.get("pid")}
    mail_of_uid = {a["uid"]: a["email"] for a in acc if a.get("uid")}
    old = dict(_docs(fs, "referrals"))
    now = dt.datetime.now(dt.timezone.utc)
    changed = 0
    for gid, g in subs:
        c = codes.get(g.get("ref") or "")
        if not c or g.get("test"):
            continue
        m = by_id.get(pid_of_gid.get(gid)) or (by_mail.get(mail_key(g["email"])) if g.get("email") else None)
        st, n = status_of(g, m, mail_of_uid.get(c.get("uid")), paying)
        o = old.get(gid) or {}
        if o.get("status") == "unlocked":  # never taken back
            st, n = "unlocked", PAYMENTS
        doc = {"uid": c.get("uid") or "", "code": g["ref"], "friend": g.get("name") or "", "status": st, "payments": n}
        if not o:
            doc["t"] = _ts(g.get("t")) or now
        if st in ("resident", "ended", "unlocked") and not o.get("residentAt"):
            doc["residentAt"] = now.isoformat()
        if st == "unlocked" and not o.get("unlockedAt"):
            doc["unlockedAt"] = now.isoformat()
        same = lambda k, v: (float(o.get(k) or 0) == float(v)) if isinstance(v, (int, float)) else str(o.get(k) or "") == str(v)
        if any(not same(k, v) for k, v in doc.items()):
            changed += 1
            if not dry:
                fs.set(f"referrals/{gid}", doc)
                if st == "unlocked" and o.get("status") != "unlocked":
                    try:
                        from activity_log import log as act
                        act(fs, "referral", f"Fast-Track: {doc['friend']} hat 3× bezahlt, 25 € Guthaben freigeschaltet",
                            uid=doc["uid"], slug=c.get("slug") or "", name=c.get("name") or "", ref=f"referrals/{gid}")
                    except Exception as e:
                        print("referral activity log failed:", e)
    write_wallets(fs, dry=dry)
    return f"referrals: {len(subs)} Fast-Track mixes, {changed} updated"


def _ts(x):
    return dt.datetime.fromisoformat(str(x).replace("Z", "+00:00")) if x else x


def spent_of(fs, buys=None, shop=None, arch=None, merch=None):
    """Credit used per resident: push credits bought with it, ISR Shop orders refunded from it (or on their way) and orders in
    the mini shop (merch_orders.py, creditWallet in cents)."""
    from paypal_push import PACKS
    out = {}
    for _, b in (buys if buys is not None else fs.query("pushBuys", "wallet", True)):
        if b.get("status") == "paid":
            out[b.get("uid")] = out.get(b.get("uid"), 0) + float(b.get("amount") or PACKS.get(str(int(b.get("pack") or 0)), 0))
    for _, w in (shop if shop is not None else _docs(fs, "walletShop")):
        if w.get("status") in ("sending", "done"):
            out[w.get("uid")] = out.get(w.get("uid"), 0) + float(w.get("amount") or 0)
    for _, w in (arch if arch is not None else _docs(fs, "walletArchive")):
        if w.get("status") == "paid":
            out[w.get("uid")] = out.get(w.get("uid"), 0) + float(w.get("amount") or 0)
    for _, o in (merch if merch is not None else _docs(fs, "merchOrders")):
        if o.get("status") in ("paid", "production", "shipped") and o.get("creditWallet"):
            out[o.get("uid")] = out.get(o.get("uid"), 0) + float(o["creditWallet"]) / 100
    return out


def archive_price(months):
    """Gross price of the show archive paid with the credit: the PayPal plan's net price plus VAT (paypal_archive.py)."""
    import paypal_archive as pa
    net = float(pa.PRICE_YEAR if int(months) == 12 else pa.PRICE)
    return round(net * (1 + float(pa.TAX) / 100), 2)


def archive_slugs(fs, now=None):
    """Slugs whose show archive is paid with the credit right now (walletArchive until > now), for paypal_archive.py."""
    now = (now or dt.datetime.now(dt.timezone.utc)).isoformat()
    return sorted({w.get("slug") for _, w in _docs(fs, "walletArchive") if w.get("status") == "paid" and str(w.get("until") or "") > now[:10] and w.get("slug")})


def gifts_of(fs):
    """Shop vouchers family and friends bought for a resident (gifts.py), euros per login."""
    out = {}
    for _, g in fs.query("gifts", "status", "paid"):
        if g.get("uid"):
            out[g["uid"]] = out.get(g["uid"], 0) + float(g.get("amount") or 0)
    return out


def refundable(earned, gifts, spent, shop):
    """Per login, the part of the credit that may go out as money (refund of an order in the old ISR Shop, walletShop): only
    Fast-Track credit, never a gift."""
    out = {}
    for u in earned:
        sent = sum(float(w.get("amount") or 0) for _, w in shop if w.get("uid") == u and w.get("status") in ("sending", "done"))
        out[u] = round(max(0.0, min(earned[u] - spent.get(u, 0), earned[u] - gifts.get(u, 0) - sent)), 2)
    return out


def earned_of(fs, refs=None, choices=None, gifts=None):
    """(earned, pending): Fast-Track rewards taken as credit plus the vouchers received as a gift."""
    earned, pending = dict(gifts if gifts is not None else gifts_of(fs)), {}
    choices = dict(choices if choices is not None else _docs(fs, "refChoice"))
    for gid, r in (refs if refs is not None else _docs(fs, "referrals")):
        u = r.get("uid")
        if not u:
            continue
        if r.get("status") == "unlocked":
            c = choices.get(gid) or {}
            if c.get("uid") == u and c.get("choice") == "credit":
                earned[u] = earned.get(u, 0) + REWARD
        elif r.get("status") == "resident":
            pending[u] = pending.get(u, 0) + REWARD
    return earned, pending


def write_wallets(fs, dry=False, spent=None):
    gifts, shop = gifts_of(fs), _docs(fs, "walletShop")
    earned, pending = earned_of(fs, gifts=gifts)
    spent = spent if spent is not None else spent_of(fs, shop=shop)
    refund = refundable(earned, gifts, spent, shop)
    old = dict(_docs(fs, "wallet"))
    n = 0
    for u in set(earned) | set(pending) | set(spent) | set(old):
        if not u:
            continue
        e, p, s = round(earned.get(u, 0), 2), round(pending.get(u, 0), 2), round(spent.get(u, 0), 2)
        w = {"earned": e, "pending": p, "spent": s, "available": round(max(0.0, e - s), 2), "refund": refund.get(u, 0.0)}
        o = old.get(u) or {}
        if any(abs(float(o.get(k) or 0) - v) > 0.001 for k, v in w.items()) or not o:
            n += 1
            if not dry:
                fs.set(f"wallet/{u}", {**w, "t": dt.datetime.now(dt.timezone.utc)})
    return n


def payout(h, wid, w, amount, batch=None, subject="Your ISR Shop order",
           message="Ibiza Stardust Radio: your shop order, paid with your Mission Control credit. Enjoy your merch!", note=None):
    from paypal_donations import PP
    batch = batch or f"isrwallet-{wid}"
    body = {"sender_batch_header": {"sender_batch_id": batch, "email_subject": subject, "email_message": message},
            "items": [{"recipient_type": "EMAIL", "receiver": w["paypal"], "sender_item_id": wid,
                       "amount": {"value": f"{amount:.2f}", "currency": "EUR"},
                       "note": note or f"ISR Mission Control credit: shop order {w.get('order', '')}"}]}
    r = requests.post(f"{PP}/v1/payments/payouts", headers={**h, "Content-Type": "application/json"}, json=body, timeout=30)
    if r.status_code in (200, 201):
        return {"batch": r.json()["batch_header"]["payout_batch_id"], "status": "sent"}, ""
    j = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if j.get("name") == "DUPLICATE_REQUEST_ID" or "SENDER_BATCH_ID_ALREADY_USED" in r.text:
        return {"batch": batch, "status": "sent"}, ""
    if r.status_code in (401, 403):
        return None, "PayPal-Auszahlungen (Payouts) sind für das Konto nicht freigeschaltet"
    return None, f"PayPal {r.status_code}: {j.get('message') or r.text[:200]}"


def spend(fs, token):
    """Uses the credit for new push credit purchases and ISR Shop orders, oldest first. token() gives PayPal headers."""
    from paypal_push import PACKS
    buys = fs.query("pushBuys", "wallet", True)
    shop = _docs(fs, "walletShop")
    arch = _docs(fs, "walletArchive")
    choices = _docs(fs, "refChoice")
    if not buys and not shop and not arch and not choices:
        return "wallet: nothing to pay"
    refs = _docs(fs, "referrals")
    gifts = gifts_of(fs)
    earned, _ = earned_of(fs, refs, choices, gifts)
    spent = spent_of(fs, buys, shop, arch)
    left = lambda u: round(earned.get(u, 0) - spent.get(u, 0), 2)
    now, h, paid, sent = dt.datetime.now(dt.timezone.utc), None, 0, 0
    for bid, b in sorted(buys, key=lambda x: str(x[1].get("t") or "")):
        if b.get("status") != "new":
            continue
        u, price = b.get("uid"), float(PACKS.get(str(int(b.get("pack") or 0)), 0) or 0)
        if not price:
            fs.set(f"pushBuys/{bid}", {"status": "nocredit", "problem": "unknown pack", "checked": now}); continue
        if left(u) + 0.001 < price:
            fs.set(f"pushBuys/{bid}", {"status": "nocredit", "problem": "not enough credit", "checked": now}); continue
        spent[u] = spent.get(u, 0) + price
        fs.set(f"pushBuys/{bid}", {"status": "paid", "amount": price, "paidAt": now, "problem": ""}); paid += 1
    for wid, w in sorted(shop, key=lambda x: str(x[1].get("t") or "")):
        u = w.get("uid")
        if w.get("status") == "new":
            try:
                total = float(str(w.get("total") or 0).replace(",", "."))
            except ValueError:
                total = 0.0
            amt = round(min(total, refundable(earned, gifts, spent, shop).get(u, 0)), 2)
            if amt <= 0:
                fs.set(f"walletShop/{wid}", {"status": "nocredit", "checked": now}); continue
            spent[u] = spent.get(u, 0) + amt
            fs.set(f"walletShop/{wid}", {"status": "sending", "amount": amt, "checked": now})  # reserved first: never paid twice
            w["status"], w["amount"] = "sending", amt
        if w.get("status") != "sending":
            continue
        h = h or token()
        p, problem = payout(h, wid, w, float(w["amount"]))
        if p:
            fs.set(f"walletShop/{wid}", {"status": "done", "payout": p, "doneAt": now, "problem": ""}); sent += 1
        elif w.get("problem") != problem:
            fs.set(f"walletShop/{wid}", {"problem": problem, "checked": now})
    # show archive paid with the credit: 1 month or 1 year from the end of an earlier one (or from today)
    booked = 0
    for aid, w in sorted(arch, key=lambda x: str(x[1].get("t") or "")):
        if w.get("status") != "new":
            continue
        u, months = w.get("uid"), int(w.get("months") or 0)
        if months not in (1, 12):
            fs.set(f"walletArchive/{aid}", {"status": "nocredit", "problem": "unknown period", "checked": now}); continue
        price = archive_price(months)
        if left(u) + 0.001 < price:
            fs.set(f"walletArchive/{aid}", {"status": "nocredit", "problem": "not enough credit", "checked": now}); continue
        from sync_patreon import add_months
        start = max([now.date().isoformat()] + [str(x.get("until") or "") for _, x in arch if x.get("slug") == w.get("slug") and x.get("status") == "paid"])
        until = add_months(start, months)
        spent[u] = spent.get(u, 0) + price
        fs.set(f"walletArchive/{aid}", {"status": "paid", "amount": price, "from": start, "until": until, "paidAt": now, "problem": ""})
        w.update(status="paid", until=until); booked += 1
    # €15 cash instead of the €25 credit, by PayPal payout (only for an unlocked friend of this resident)
    cash = 0
    ref_of = dict(refs)
    for gid, c in choices:
        r = ref_of.get(gid) or {}
        if c.get("choice") != "cash" or c.get("payout") or r.get("status") != "unlocked" or r.get("uid") != c.get("uid") or not c.get("paypal"):
            continue
        h = h or token()
        p, problem = payout(h, gid, c, CASH, batch=f"isrrefcash-{gid}", subject="Your ISR Fast-Track reward",
                            message="Ibiza Stardust Radio: thank you for inviting a DJ friend. Here is your Fast-Track reward!",
                            note=f"ISR Fast-Track reward: {r.get('friend', '')}")
        if p:
            fs.set(f"refChoice/{gid}", {"payout": {**p, "amount": CASH}, "status": "done", "doneAt": now, "problem": ""}); cash += 1
        elif c.get("problem") != problem:
            fs.set(f"refChoice/{gid}", {"problem": problem, "checked": now})
    write_wallets(fs, spent=spent)
    return f"wallet: {paid} push packs, {booked} archive periods paid with credit, {sent} shop orders refunded, {cash} cash rewards sent"
