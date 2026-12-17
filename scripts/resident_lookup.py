"""Resident lookup table (Dragan, 17.12.2026): one row per Patreon member and per resident page, with DJ name, Patreon
e-mail, Patreon tier and payment state, straight from Patreon. Claude looks residents up here instead of guessing a
tier from Koalendar or old bookings.

Rows join, per DJ:
- Patreon (members() in sync_patreon.py): names, e-mail, current tier (or the last tier in the pledge history for
  someone who left), status, joined, last charge, next charge, monthly/yearly, amount, currency
- the resident page (residents.json) via patreon-map.json or the name match the website itself uses
- Mission Control logins (Firestore access/*: e-mail, slug, disabled) via Patreon member id, e-mail or slug
- DJ names as booked in the Google Calendar, by booking e-mail (bookings())
- second addresses from slot-check-alias.json (only sha256 hashes, so a query by e-mail is hashed the same way)

Nothing personal is printed or committed: the table goes to /tmp/lookup.json, the workflow encrypts it with
scripts/cleanup-pub.pem (only the site owner's key reads it), the public log shows counts only."""
import datetime as dt, json, os, sys

sys.path.insert(0, os.path.dirname(__file__))
from sync_patreon import members, nkey, paying, expiry, load_extra  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def state(m, today):
    """German one-liner of the payment state, same rule as sync_patreon.paying()."""
    if m["charge_status"] == "Declined" or m["status"] == "declined_patron":
        return "abgelehnt", f"Zahlung abgelehnt (letzte Abbuchung {m['charge'] or '?'}), Zugang gesperrt"
    if m["status"] == "active_patron":
        return "zahlt", f"zahlt ({'jährlich' if int(m.get('cadence') or 1) == 12 else 'monatlich'}), nächste Abbuchung {m['next'] or '?'}"
    if m["status"] == "former_patron":
        ex = expiry(m)
        if ex and ex > today:
            return "gekuendigt_laeuft", f"gekündigt, Mitgliedschaft läuft noch bis {ex}"
        return "ehemalig", f"gekündigt/ehemalig, Mitgliedschaft endete {ex or '?'}"
    return "free", "kostenloses Mitglied (Free), zahlt nicht"


def logins():
    """Mission Control logins from Firestore access/* (resident logins only, guests left out)."""
    if not os.environ.get("GCP_SA_KEY"):
        return []
    from sync_calendar import session
    s, project = session()
    base = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
    out, token = [], None
    while True:
        r = s.get(f"{base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            f = {k: (v.get("stringValue") if "stringValue" in v else v.get("booleanValue")) for k, v in d.get("fields", {}).items()}
            if f.get("role") == "guest":
                continue
            out.append({"email": (f.get("email") or "").lower(), "slug": f.get("slug") or "", "name": f.get("name") or "", "pid": f.get("pid") or "",
                        "disabled": bool(f.get("disabled")), "tier": f.get("tier") or ""})
        token = j.get("nextPageToken")
        if not token:
            return out


def bookings():
    """DJ names as booked in the Google Calendar (Koalendar / Mission Control), by booking e-mail: 6 months back to
    3 months ahead. That is where stage names like "DJ Storm" live when the page/login carries the civil name."""
    import hashlib, re
    import requests
    from sync_calendar import session, CAL
    from slot_check import text, field
    s, _ = session()
    now = dt.datetime.now(dt.timezone.utc)
    url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events"
    out, page = {}, None
    while True:
        p = {"timeMin": (now - dt.timedelta(days=183)).isoformat(), "timeMax": (now + dt.timedelta(days=92)).isoformat(),
             "singleEvents": "true", "maxResults": 2500, **({"pageToken": page} if page else {})}
        d = s.get(url, params=p, timeout=30).json()
        for e in d.get("items", []):
            if e.get("status") == "cancelled":
                continue
            desc = text(e.get("description"))
            g = re.search(r"(?:Guest|resident)\s*•\s*(.*?)\s*\(([^)@\s]+@[^)\s]+)\)", desc)
            mails = [g.group(2).lower()] if g else []
            mails += [x["email"].lower() for x in e.get("attendees", []) if not x.get("self") and x.get("email")]
            names = [n.strip() for n in (e.get("summary", ""), field(desc, "DJ Name")) if n and n.strip()]
            for m in dict.fromkeys(mails):
                for key in (m, "#" + hashlib.sha256(m.encode()).hexdigest()[:16]):
                    for n in names:
                        out.setdefault(key, {})[n] = out.get(key, {}).get(n, 0) + 1
        page = d.get("nextPageToken")
        if not page:
            return {k: [n for n, _ in sorted(v.items(), key=lambda x: -x[1])][:4] for k, v in out.items()}


def main():
    tok = os.environ.get("PATREON_TOKEN")
    if not tok:
        print("PATREON_TOKEN missing"); sys.exit(1)
    today = dt.date.today().isoformat()
    try:
        load_extra()
    except Exception as e:
        print("extra months not readable:", e)
    ms = members(tok)
    res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
    by_slug = {r["slug"]: r for r in res}
    pmap = json.load(open(os.path.join(ROOT, "patreon-map.json"), encoding="utf-8"))
    slug_of_mid = {mid: slug for slug, mid in pmap.items()}
    ap = os.path.join(ROOT, "slot-check-alias.json")
    alias = json.load(open(ap, encoding="utf-8")) if os.path.exists(ap) else {}
    alias_of = {}
    for h, mid in alias.items():
        alias_of.setdefault(mid, []).append(h)
    by_key = {}
    for r in res:
        for k in (nkey(r["name"]), nkey(r["slug"])):
            if len(k) >= 3:
                by_key.setdefault(k, r)
    try:
        acc = logins()
    except Exception as e:
        print("logins not readable:", e); acc = []

    try:
        booked = bookings()
    except Exception as e:
        print("calendar not readable:", e); booked = {}

    rows, used = [], set()
    for m in ms:
        page, how = by_slug.get(slug_of_mid.get(m["id"])), "patreon-map"
        if not page:
            page = next((by_key[nkey(n)] for n in m["names"] if n and len(nkey(n)) >= 3 and nkey(n) in by_key), None)
            how = "Name" if page else ""
        st, txt = state(m, today)
        lg = [a for a in acc if a["pid"] == m["id"] or (m["email"] and a["email"] == m["email"]) or (page and a["slug"] == page["slug"])]
        if page:
            used.add(page["slug"])
        rows.append({
            # DJ name: the resident page, else the name on the Mission Control login (new residents without a page yet)
            "dj": page["name"] if page else next((a["name"] for a in lg if a["name"]), ""),
            "slug": page["slug"] if page else next((a["slug"] for a in lg if a["slug"]), ""), "page_match": how,
            "page_active": bool(page and page.get("active")),
            "patreon_names": [n for n in dict.fromkeys(m["names"]) if n], "email": m["email"],
            "tier": m["tier"] or "", "last_tier": m.get("last_tier") or "", "state": st, "state_text": txt,
            "patreon_status": m["status"] or "", "paying": paying(m, today),
            "joined": m["joined"], "last_charge": m["charge"], "charge_status": m["charge_status"], "next_charge": m["next"],
            "until": expiry(m) if m["status"] == "former_patron" else "", "cadence": "jährlich" if int(m.get("cadence") or 1) == 12 else "monatlich",
            "amount_cents": m["paid"], "tier_cents": m["tier_cents"], "currency": m["currency"],
            "logins": [{"email": a["email"], "slug": a["slug"], "name": a["name"], "disabled": a["disabled"]} for a in lg],
            "alias_hashes": alias_of.get(m["id"], []), "member_id": m["id"],
            "booked_as": list(dict.fromkeys(n for k in [m["email"], *[a["email"] for a in lg], *["#" + h for h in alias_of.get(m["id"], [])]] if k
                                            for n in booked.get(k, [])))[:4]})
    # resident pages without any Patreon member (e.g. alwaysActive, or paying under a name nobody mapped yet)
    for r in res:
        if r["slug"] in used:
            continue
        lg = [a for a in acc if a["slug"] == r["slug"]]
        rows.append({"dj": r["name"], "slug": r["slug"], "page_match": "", "page_active": bool(r.get("active")),
                     "patreon_names": [], "email": "", "tier": r.get("tier") or "", "last_tier": "", "state": "kein_patreon",
                     "state_text": "Resident-Seite ohne gefundenes Patreon-Mitglied" + (" (von Hand freigeschaltet: alwaysActive)" if r.get("alwaysActive") else ""),
                     "patreon_status": "", "paying": False, "logins": [{"email": a["email"], "slug": a["slug"], "disabled": a["disabled"]} for a in lg],
                     "alias_hashes": [], "member_id": "", "booked_as": list(dict.fromkeys(n for a in lg for n in booked.get(a["email"], [])))[:4]})
    out = {"created": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "rows": rows}
    json.dump(out, open("/tmp/lookup.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    cnt = {}
    for x in rows:
        cnt[x["state"]] = cnt.get(x["state"], 0) + 1
    print(f"lookup rows: {len(rows)} (patreon members {len(ms)}, resident pages {len(res)}, logins {len(acc)}): {json.dumps(cnt)}")


if __name__ == "__main__":
    main()
