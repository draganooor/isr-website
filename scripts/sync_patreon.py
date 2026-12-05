"""Mark residents as active/inactive from Patreon (active patrons only).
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

def members(tok):
    camps = get(f"{API}/campaigns", tok)["data"]
    out = []
    for c in camps:
        url = f"{API}/campaigns/{c['id']}/members"
        base = {"include": "user,currently_entitled_tiers", "fields[member]": "full_name,email,patron_status,pledge_relationship_start,last_charge_date,last_charge_status,currently_entitled_amount_cents",
                "fields[user]": "full_name,vanity", "fields[tier]": "title,amount_cents", "page[count]": 500}
        # the pledge history tells the currency the patron pays in (amounts are in the patron's currency, tier prices in the campaign's)
        hist = {**base, "include": base["include"] + ",pledge_history", "fields[pledge-event]": "currency_code,date"}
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
                hs = [events.get(e["id"], {}) for e in (m.get("relationships", {}).get("pledge_history", {}).get("data") or [])]
                hs = sorted([e for e in hs if e.get("currency_code")], key=lambda e: e.get("date") or "")
                out.append({"id": m["id"], "status": a.get("patron_status"), "names": [a.get("full_name"), u.get("full_name"), u.get("vanity")],
                            "email": (a.get("email") or "").lower(), "tier": ent[-1]["title"].strip() if ent else "",
                            "start": (a.get("pledge_relationship_start") or "")[:7],
                            "charge": (a.get("last_charge_date") or "")[:10], "charge_status": a.get("last_charge_status") or "",
                            "paid": a.get("currently_entitled_amount_cents") or 0, "tier_cents": (ent[-1].get("amount_cents") or 0) if ent else 0,
                            "currency": hs[-1]["currency_code"] if hs else ""})
            url = (d.get("links") or {}).get("next")
    return out

def paying(m, month=None):
    """Counts as a paying resident: an active patron whose latest charge was not declined. Patrons who pay yearly or on
    their join date count too, even if their last charge was before this month. Cancelled or declined: not paying
    (if a declined payment goes through later, the next sync shows the page and unlocks the login again)."""
    return m["status"] == "active_patron" and m["charge_status"] != "Declined"


def lock_logins(res, ms, paying_ids, dry):
    """Logins follow the residency: a resident whose page is now hidden (and new residents whose Patreon membership lapsed)
    get access/{uid}.disabled = true with disabledBy "patreon"; once they pay again, those (and only those) are unlocked.
    Logins ISR locked by hand on the admin page stay as they are."""
    if not os.environ.get("GCP_SA_KEY"):
        print("GCP_SA_KEY missing, logins not checked"); return [], []
    from sync_calendar import session
    from paypal_donations import FS
    s, project = session(); fs = FS(s, project)
    by_slug = {r["slug"]: r for r in res}
    pay_mail = {m["email"] for m in ms if m["id"] in paying_ids and m["email"]}
    lapsed_mail = {m["email"] for m in ms if m["id"] not in paying_ids and m["email"]} - pay_mail
    lock, unlock, token = [], [], None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: (v.get("stringValue") if "stringValue" in v else v.get("booleanValue")) for k, v in d.get("fields", {}).items()}
            uid, slug, mail = d["name"].rsplit("/", 1)[1], f.get("slug"), (f.get("email") or "").lower()
            page = by_slug.get(slug)
            off = (not page["active"] and not page.get("alwaysActive")) if page else (mail in lapsed_mail)
            if off and not f.get("disabled"):
                lock.append(slug)
                if not dry: fs.set(f"access/{uid}", {"disabled": True, "disabledBy": "patreon"})
            elif not off and f.get("disabled") and f.get("disabledBy") == "patreon":
                unlock.append(slug)
                if not dry:
                    fs.set(f"access/{uid}", {"disabled": False, "disabledBy": ""})
        token = j.get("nextPageToken")
        if not token:
            break
    print(f"logins {'to lock' if dry else 'locked'}: {len(lock)}, {'to unlock' if dry else 'unlocked'}: {len(unlock)}")
    return lock, unlock


def main():
    tok = os.environ.get("PATREON_TOKEN")
    if not tok:
        print("PATREON_TOKEN missing, nothing to do"); return
    ms = members(tok)
    import datetime as dt
    month, dry = dt.date.today().strftime("%Y-%m"), os.environ.get("DRY") == "1"
    active = [m for m in ms if paying(m, month)]
    print(f"patreon members: {len(ms)}, paying: {len(active)} (active patrons with a declined charge left out: "
          f"{sum(m['status'] == 'active_patron' and m['charge_status'] == 'Declined' for m in ms)}){' [dry run: nothing is changed]' if dry else ''}")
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
    lock, unlock = lock_logins(res, ms, act_ids, dry)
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
              "active_not_charged_this_month": [{"names": m["names"], "last_charge": m["charge"], "charge_status": m["charge_status"], "start": m["start"]}
                                                for m in ms if m["status"] == "active_patron" and not ((m["charge"] or "")[:7] == month and m["charge_status"] == "Paid")],
              "pages_hidden_now": hide, "pages_shown_now": show, "logins_locked_now": lock, "logins_unlocked_now": unlock,
              "archive_unclear": [{"names": m["names"], "tier": m["tier"], "paid_cents": m["paid"], "currency": m["currency"], "tier_cents": m["tier_cents"]} for m in unclear]}
    open("/tmp/report.json", "w").write(json.dumps(report, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main()
