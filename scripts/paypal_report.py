"""PayPal report (manual workflow paypal-report.yml): lists every incoming PayPal payment of the last DAYS days
next to what the supporter automation (paypal_donations.py) did with it.

The repository is public, so the log shows no e-mail addresses and only the payer's initials. A matched payment shows
the guest's DJ name (public anyway). Payments PayPal still marks as pending (status P) are listed too, because the
automation only handles completed ones (status S)."""
import datetime as dt, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import paypal_donations as pp
from sync_calendar import session


def initials(name):
    return "".join(w[0].upper() + "." for w in (name or "").split() if w[:1].isalpha()) or "?"


def main():
    if not os.environ.get("PAYPAL_CLIENT_ID") or not os.environ.get("PAYPAL_SECRET"):
        print("PayPal secrets are not set"); return
    days = int(os.environ.get("DAYS") or 30)
    s, project = session()
    fs = pp.FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    rows, start = [], now - dt.timedelta(days=days)
    while start < now:  # the Transaction Search API allows at most 31 days per call
        end = min(start + dt.timedelta(days=31), now)
        rows += pp.transactions(start, end)
        start = end
    print(f"PayPal payments in, last {days} days (times UTC). Note: PayPal can list a payment up to ~3 hours late.\n")
    print(f"{'date':16}  {'amount':>9}  {'status':6}  {'code':5}  {'payer':8}  automation")
    n, seen = 0, set()
    for t in sorted(rows, key=lambda t: t.get("transaction_info", {}).get("transaction_initiation_date", "")):
        ti, pi = t.get("transaction_info", {}), t.get("payer_info", {})
        amt = float(ti.get("transaction_amount", {}).get("value") or 0)
        if amt <= 0 or ti.get("transaction_id") in seen:
            continue  # only money that came in, each payment once (the 31-day windows share their edges)
        seen.add(ti.get("transaction_id"))
        n += 1
        nm = pi.get("payer_name", {})
        donor = nm.get("alternate_full_name") or " ".join(x for x in (nm.get("given_name"), nm.get("surname")) if x)
        rec = fs.get(f"donations/{ti.get('transaction_id')}") or {}
        sub = (ti.get("transaction_event_code") or "").startswith("T0002")
        if not pp.is_payment(ti):
            what = "not a payment from a person (bank transfer, payout, conversion or hold), ignored"
        elif sub and not pp.first_payment(fs, ti):
            what = "subscription follow-up payment (not a donation, ignored)"
        elif not rec:
            what = "not seen yet" if ti.get("transaction_status") in (None, "S") else "skipped (not completed)"
        elif rec.get("status") == "sent":
            g = fs.get(f"guests/{rec.get('guest')}") or {}
            what = f"supporter link sent to {g.get('name') or rec.get('guest')}"
        else:
            what = "no guest matched (admin page)" + (f", suggested: {', '.join(x.get('name', '') for x in rec['suggest'])}" if rec.get("suggest") else "")
        if sub and "follow-up" not in what:
            what = "first subscription payment (counts as donation): " + what
        when = (ti.get("transaction_initiation_date") or "")[:16].replace("T", " ")
        cur = ti.get("transaction_amount", {}).get("currency_code", "")
        print(f"{when:16}  {amt:>6.2f} {cur:3}  {ti.get('transaction_status') or '-':6}  {(ti.get('transaction_event_code') or '-'):5}  {initials(donor):8}  {what}")
    print(f"\n{n} payments.")


if __name__ == "__main__":
    main()
