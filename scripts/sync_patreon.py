"""Mark residents as active/inactive from Patreon (active patrons only).
Needs env PATREON_TOKEN (creator access token). Nothing personal is committed or logged:
residents.json only gets "active": true/false, the Patreon tier name (used for slot booking) and the month the membership started ("since", for the "New resident" tag). The name/email match report is encrypted
with scripts/report-pub.pem so only the site owner's key can read it."""
import json, os, re, sys, unicodedata, requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "https://www.patreon.com/api/oauth2/v2"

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
        params = {"include": "user,currently_entitled_tiers", "fields[member]": "full_name,email,patron_status,pledge_relationship_start,last_charge_date,last_charge_status",
                  "fields[user]": "full_name,vanity", "fields[tier]": "title,amount_cents", "page[count]": 500}
        while url:
            d = get(url, tok, params); params = None
            users = {u["id"]: u.get("attributes", {}) for u in d.get("included", []) if u["type"] == "user"}
            tiers = {t["id"]: t.get("attributes", {}) for t in d.get("included", []) if t["type"] == "tier"}
            for m in d["data"]:
                a = m["attributes"]; uid = (m.get("relationships", {}).get("user", {}).get("data") or {}).get("id")
                u = users.get(uid, {})
                ent = [tiers.get(t["id"], {}) for t in (m.get("relationships", {}).get("currently_entitled_tiers", {}).get("data") or [])]
                ent = sorted([t for t in ent if t.get("title")], key=lambda t: t.get("amount_cents") or 0)
                out.append({"id": m["id"], "status": a.get("patron_status"), "names": [a.get("full_name"), u.get("full_name"), u.get("vanity")],
                            "email": (a.get("email") or "").lower(), "tier": ent[-1]["title"].strip() if ent else "",
                            "start": (a.get("pledge_relationship_start") or "")[:7],
                            "charge": (a.get("last_charge_date") or "")[:10], "charge_status": a.get("last_charge_status") or ""})
            url = (d.get("links") or {}).get("next")
    return out

def main():
    tok = os.environ.get("PATREON_TOKEN")
    if not tok:
        print("PATREON_TOKEN missing, nothing to do"); return
    ms = members(tok)
    active = [m for m in ms if m["status"] == "active_patron"]
    print(f"patreon members: {len(ms)}, active: {len(active)}")
    if not active:
        print("no active patrons returned, leaving residents unchanged"); return
    path = os.path.join(ROOT, "residents.json")
    res = json.load(open(path, encoding="utf-8"))
    manual = json.load(open(os.path.join(ROOT, "patreon-map.json"))) if os.path.exists(os.path.join(ROOT, "patreon-map.json")) else {}
    act_ids = {m["id"] for m in active}
    tier_of = {m["id"]: m["tier"] for m in active}
    start_of = {m["id"]: m["start"] for m in active if re.match(r"^\d{4}-\d{2}$", m["start"] or "")}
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
        r["active"] = bool(hit) or bool(r.get("alwaysActive"))  # alwaysActive: shown without a Patreon match (set by hand)
    n_on = sum(r["active"] for r in res)
    print(f"residents active: {n_on} of {len(res)}; active patrons without resident match: {len(act_ids - matched)}")
    s = "[\n" + ",\n".join("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in r.items()) + "\n}" for r in res) + "\n]"
    open(path, "w", encoding="utf-8").write(s)
    # declined payments: Patreon only keeps the latest charge per member, so this lists who is declined right now,
    # by the month of that failed charge (counts only in the log, names only in the encrypted report)
    declined = [m for m in ms if m["status"] == "declined_patron" or m["charge_status"] == "Declined"]
    by_month = {}
    for m in declined:
        by_month[m["charge"][:7] or "unknown"] = by_month.get(m["charge"][:7] or "unknown", 0) + 1
    print("declined payments by month of last charge:", json.dumps(dict(sorted(by_month.items()))))
    report = {"declined": [{"names": m["names"], "last_charge": m["charge"], "status": m["status"], "tier": m["tier"]} for m in declined],
              "unmatched_patrons": [{"id": m["id"], "names": m["names"], "email": m["email"]} for m in active if m["id"] not in matched],
              "inactive_residents": [r["slug"] for r in res if not r["active"]]}
    open("/tmp/report.json", "w").write(json.dumps(report, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main()
