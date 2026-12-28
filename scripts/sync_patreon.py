"""Mark residents as active/inactive from Patreon (paying patrons only, see paying()).
Needs env PATREON_TOKEN (creator access token). Nothing personal is committed or logged:
residents.json only gets "active": true/false, the Patreon tier name (used for slot booking), the month the membership started ("since", for the "New resident" tag)
and "archive": true for residents who pay at least ARCHIVE_EXTRA_CENTS above their tier price (Patreon "custom amount"): that unlocks the show archive
(past shows as Mixcloud players) on their resident page, see scripts/mixcloud_archive.py. "alwaysArchive": true (set by hand) unlocks it without that. The name/email match report is encrypted
with scripts/report-pub.pem so only the site owner's key can read it."""
import json, os, re, sys, unicodedata, requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "https://www.patreon.com/api/oauth2/v2"
ARCHIVE_EXTRA_CENTS = int(os.environ.get("ARCHIVE_EXTRA_CENTS", "500"))  # show archive add-on: tier price + €5

def nkey(x):
    x = unicodedata.normalize("NFD", str(x or "")).encode("ascii", "ignore").decode().lower()
    x = re.sub(r"[^a-z0-9]", "", x)
    return re.sub(r"^dj", "", x) or x

def get(url, tok, params=None):
    r = requests.get(url, headers={"Authorization": f"Bearer {tok}", "User-Agent": "ISR website sync"}, params=params, timeout=30)
    r.raise_for_status()
    return r.json()

def last_charge(events):
    """(cents, currency) of the last payment that went through, as the patron was really charged. The member's
    currently_entitled_amount_cents is a value in the campaign's currency (EUR), whatever the patron pays in."""
    p = [e for e in events if e.get("payment_status") == "Paid" and e.get("amount_cents")]
    e = max(p, key=lambda e: e.get("date") or "") if p else {}
    return e.get("amount_cents") or 0, e.get("currency_code") or ""


def is_cancelled(events):
    """True when the last pledge event is a cancellation. Patreon keeps such a member an "active_patron" until the paid
    period is over; next_charge_date is then the day the membership ends, not a renewal."""
    p = [e for e in events if (e.get("type") or "").startswith("pledge_")]
    return bool(p) and max(p, key=lambda e: e.get("date") or "")["type"] == "pledge_delete"


def members(tok):
    camps = get(f"{API}/campaigns", tok)["data"]
    out = []
    for c in camps:
        url = f"{API}/campaigns/{c['id']}/members"
        base = {"include": "user,currently_entitled_tiers", "fields[member]": "full_name,email,patron_status,pledge_relationship_start,last_charge_date,last_charge_status,currently_entitled_amount_cents,pledge_cadence,next_charge_date",
                "fields[user]": "full_name,vanity", "fields[tier]": "title,amount_cents", "page[count]": 500}
        # the pledge history tells the currency the patron pays in (amounts are in the patron's currency, tier prices in the campaign's)
        hist = {**base, "include": base["include"] + ",pledge_history", "fields[pledge-event]": "amount_cents,currency_code,date,tier_title,type,payment_status"}
        params = hist
        while url:
            try:
                d = get(url, tok, params)
            except requests.HTTPError as e:
                if params is not hist or e.response is None or e.response.status_code != 400:
                    raise
                print("pledge history not available, currencies unknown"); params = base; continue
            params = None
            users = {u["id"]: u.get("attributes", {}) for u in d.get("included", []) if u["type"] == "user"}
            tiers = {t["id"]: t.get("attributes", {}) for t in d.get("included", []) if t["type"] == "tier"}
            events = {e["id"]: e.get("attributes", {}) for e in d.get("included", []) if e["type"] == "pledge-event"}
            for m in d["data"]:
                a = m["attributes"]; uid = (m.get("relationships", {}).get("user", {}).get("data") or {}).get("id")
                u = users.get(uid, {})
                ent = [tiers.get(t["id"], {}) for t in (m.get("relationships", {}).get("currently_entitled_tiers", {}).get("data") or [])]
                ent = sorted([t for t in ent if t.get("title")], key=lambda t: t.get("amount_cents") or 0)
                hs_all = [events.get(e["id"], {}) for e in (m.get("relationships", {}).get("pledge_history", {}).get("data") or [])]
                hs = sorted([e for e in hs_all if e.get("currency_code")], key=lambda e: e.get("date") or "")
                dates = sorted((e.get("date") or "")[:10] for e in hs_all if e.get("date"))
                out.append({"id": m["id"], "status": a.get("patron_status"), "names": [a.get("full_name"), u.get("full_name"), u.get("vanity")],
                            "email": (a.get("email") or "").lower(), "tier": ent[-1]["title"].strip() if ent else "",
                            "start": (a.get("pledge_relationship_start") or "")[:7], "joined": (a.get("pledge_relationship_start") or "")[:10],
                            "charge": (a.get("last_charge_date") or "")[:10], "charge_status": a.get("last_charge_status") or "",
                            "paid": a.get("currently_entitled_amount_cents") or 0, "tier_cents": (ent[-1].get("amount_cents") or 0) if ent else 0,
                            "charged": last_charge(hs_all), "cancelled": is_cancelled(hs_all),
                            "currency": hs[-1]["currency_code"] if hs else "",
                            # last tier seen in the pledge history: a former patron has no entitled tier any more (resident_lookup.py)
                            "last_tier": next((e["tier_title"].strip() for e in reversed(hs) if (e.get("tier_title") or "").strip()), ""),
                            "cadence": a.get("pledge_cadence") or 1, "next": (a.get("next_charge_date") or "")[:10],
                            # Fast-Track referrals (referrals.py): months with a paid charge ("YYYY-MM") and the first day
                            # this patron shows up in the pledge history (on Patreon before = not a new resident)
                            "charges": sorted({(e.get("date") or "")[:7] for e in hs_all if e.get("payment_status") == "Paid"
                                               and e.get("type") in ("subscription", "pledge_start") and e.get("date")}),
                            "first": dates[0] if dates else (a.get("pledge_relationship_start") or "")[:10]})
            url = (d.get("links") or {}).get("next")
    return out

# extra months on top of the paid period, by Patreon member id (prize wheel: a yearly payer who wins the free residency
# month gets the membership extended by one month, Dragan 16.12.2026). Kept in Firestore private/extraMonths, loaded
# by load_extra() before paying() is used.
EXTRA = {}


def load_extra(fs=None):
    try:
        if fs is None:
            from sync_calendar import session
            from paypal_donations import FS
            fs = FS(*session())
        EXTRA.clear(); EXTRA.update(json.loads((fs.get("private/extraMonths") or {}).get("data") or "{}"))
    except Exception as e:
        print("extra months not readable:", e)
    return EXTRA


def add_months(iso, n):
    import datetime as dt
    d = dt.date.fromisoformat(iso)
    y, mo = divmod(d.month - 1 + n, 12)
    y, mo = d.year + y, mo + 1
    last = [31, 29 if y % 4 == 0 and (y % 100 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]
    return dt.date(y, mo, min(d.day, last)).isoformat()


def expiry(m):
    """Day a membership runs out after a cancellation: the last paid charge plus one billing period (Patreon bills on the
    join date, monthly or yearly, and members keep their benefits until the next billing date)."""
    extra = int(EXTRA.get(m.get("id"), 0) or 0)
    if m.get("next"):
        return add_months(m["next"], extra) if extra else m["next"]
    if m["charge_status"] != "Paid" or not re.match(r"^\d{4}-\d{2}-\d{2}$", m["charge"] or ""):
        return ""
    return add_months(m["charge"], int(m.get("cadence") or 1) + extra)


def paying(m, today=None):
    """The rule (Patreon decides): an active patron whose latest charge was not declined has access. Declined (by the bank or
    the DJ): locked right away, unlocked again as soon as a charge goes through. Cancelled: access until the membership
    runs out (expiry()), locked on that day."""
    import datetime as dt
    today = today or dt.date.today().isoformat()
    if m["charge_status"] == "Declined" or m["status"] == "declined_patron":
        return False
    if m["status"] == "active_patron":
        return True
    return m["status"] == "former_patron" and expiry(m) > today


def public_tiers(tok):
    """Published Patreon tiers for the public "Become a resident" page (join/): title, price, description, join link.
    Only what Patreon itself shows publicly on the campaign page; free tiers are left out. Written to tiers.json."""
    out = []
    for c in get(f"{API}/campaigns", tok)["data"]:
        d = get(f"{API}/campaigns/{c['id']}", tok, {"include": "tiers", "fields[campaign]": "vanity,url",
                 "fields[tier]": "title,amount_cents,description,published,url,image_url,remaining,user_limit"})
        for t in d.get("included", []):
            a = t.get("attributes", {})
            if t["type"] != "tier" or not a.get("published") or not a.get("amount_cents") or not (a.get("title") or "").strip():
                continue
            url = a.get("url") or ""
            if url.startswith("/"): url = "https://www.patreon.com" + url
            out.append({"id": t["id"], "title": a["title"].strip(), "cents": a["amount_cents"], "description": a.get("description") or "",
                        "url": url or f"https://www.patreon.com/checkout/{(d['data'].get('attributes') or {}).get('vanity') or 'ibizastardustradio'}?rid={t['id']}",
                        "image": a.get("image_url") or "", "soldOut": a.get("user_limit") is not None and a.get("remaining") == 0})
    return sorted(out, key=lambda t: t["cents"])


def main():
    tok = os.environ.get("PATREON_TOKEN")
    if not tok:
        print("PATREON_TOKEN missing, nothing to do"); return
    try:
        tiers = public_tiers(tok)
        print(f"public tiers: {len(tiers)}"); print(json.dumps([{k: t[k] for k in ("title", "cents", "soldOut", "url")} for t in tiers], ensure_ascii=False))
        if tiers and os.environ.get("DRY") != "1":
            json.dump({"currency": os.environ.get("PATREON_CURRENCY", "EUR"), "tiers": tiers}, open(os.path.join(ROOT, "tiers.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    except requests.HTTPError as e:
        print("tiers not available:", e)
    ms = members(tok)
    import datetime as dt
    dry = os.environ.get("DRY") == "1"
    load_extra()
    active = [m for m in ms if paying(m)]
    print(f"patreon members: {len(ms)}, paying: {len(active)} (cancelled, until their membership runs out: "
          f"{sum(m['status'] == 'former_patron' for m in active)}){' [dry run: nothing is changed]' if dry else ''}")
    if not active:
        print("no active patrons returned, leaving residents unchanged"); return
    path = os.path.join(ROOT, "residents.json")
    res = json.load(open(path, encoding="utf-8"))
    manual = json.load(open(os.path.join(ROOT, "patreon-map.json"))) if os.path.exists(os.path.join(ROOT, "patreon-map.json")) else {}
    act_ids = {m["id"] for m in active}
    tier_of = {m["id"]: m["tier"] for m in active}
    start_of = {m["id"]: m["start"] for m in active if re.match(r"^\d{4}-\d{2}$", m["start"] or "")}
    # show archive add-on: paying at least ARCHIVE_EXTRA_CENTS above the tier price. Only comparable when the patron pays in the
    # campaign's currency (taken as the one most patrons pay in); the others are listed in the encrypted report as "archive_unclear".
    curs = [m["currency"] for m in active if m["currency"]]
    main_cur = max(set(curs), key=curs.count) if curs else ""
    unclear = [m for m in active if m["tier_cents"] and m["paid"] > m["tier_cents"] and main_cur and m["currency"] != main_cur]
    archive_of = {m["id"] for m in active if m["tier_cents"] and m["paid"] - m["tier_cents"] >= ARCHIVE_EXTRA_CENTS
                  and (not main_cur or m["currency"] == main_cur)}
    keys = {}
    for m in active:
        for n in m["names"]:
            k = nkey(n)
            if len(k) >= 3: keys.setdefault(k, m["id"])
    matched = set()
    for r in res:
        mid = manual.get(r["slug"])
        hit = (mid in act_ids) if mid else False
        who = mid if hit else None
        if not hit:
            for k in (nkey(r["name"]), nkey(r["slug"])):
                if k in keys: hit = True; who = keys[k]; matched.add(who); break
        else:
            matched.add(mid)
        # Patreon tier (highest one the patron is entitled to) decides which slots they can book
        if who and tier_of.get(who): r["tier"] = tier_of[who]
        else: r.pop("tier", None)
        # month the resident joined (start of their Patreon membership), drives the "New resident" tag on the site
        if who and start_of.get(who): r["since"] = start_of[who]
        # show archive on the resident page (alwaysArchive: unlocked by hand)
        if (who in archive_of) or r.get("alwaysArchive"): r["archive"] = True
        else: r.pop("archive", None)
        r["active"] = bool(hit) or bool(r.get("alwaysActive"))  # alwaysActive: shown without a Patreon match (set by hand)
        if r.get("duplicateOf"): r["active"] = False  # second entry of the same DJ (set by hand), never shown; nothing deleted
    n_on = sum(r["active"] for r in res)
    print(f"residents active: {n_on} of {len(res)}; active patrons without resident match: {len(act_ids - matched)}")
    print(f"show archive: {sum(1 for r in res if r.get('archive'))} residents; campaign currency {main_cur or 'unknown'}; higher amount in another currency: {len(unclear)}")
    s = "[\n" + ",\n".join("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in r.items()) + "\n}" for r in res) + "\n]"
    before = {r["slug"]: r.get("active") for r in json.load(open(path, encoding="utf-8"))}
    if not dry:
        open(path, "w", encoding="utf-8").write(s)
    hide = [r["slug"] for r in res if before.get(r["slug"]) and not r["active"]]
    show = [r["slug"] for r in res if not before.get(r["slug"]) and r["active"]]
    print(f"resident pages {'to hide' if dry else 'hidden'}: {len(hide)}, {'to show' if dry else 'shown'}: {len(show)}")
    try:  # logins follow Patreon too (also every few minutes in the calendar sync, patreon_logins.py)
        import patreon_logins
        print(patreon_logins.run(None, None, ms=ms, dry=dry))
    except Exception as e:
        print("patreon logins failed:", e)

    # declined payments: Patreon only keeps the latest charge per member, so this lists who is declined right now,
    # by the month of that failed charge (counts only in the log, names only in the encrypted report)
    declined = [m for m in ms if m["status"] == "declined_patron" or m["charge_status"] == "Declined"]
    by_month = {}
    for m in declined:
        by_month[m["charge"][:7] or "unknown"] = by_month.get(m["charge"][:7] or "unknown", 0) + 1
    print("declined payments by month of last charge:", json.dumps(dict(sorted(by_month.items()))))
    report = {"declined": [{"names": m["names"], "last_charge": m["charge"], "status": m["status"], "tier": m["tier"]} for m in declined],
              "unmatched_patrons": [{"id": m["id"], "names": m["names"], "email": m["email"]} for m in active if m["id"] not in matched],
              "inactive_residents": [r["slug"] for r in res if not r["active"]],
              "pages_hidden_now": hide, "pages_shown_now": show, "cancelled_until": [{"names": m["names"], "until": expiry(m)} for m in ms if m["status"] == "former_patron" and paying(m)],
              "archive_unclear": [{"names": m["names"], "tier": m["tier"], "paid_cents": m["paid"], "currency": m["currency"], "tier_cents": m["tier_cents"]} for m in unclear]}
    open("/tmp/report.json", "w").write(json.dumps(report, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main()
