"""Weekly slot check (Dragan, 14.12.2026): before the Monday line-up poster, every resident slot of the coming week
is checked against Patreon, so slots of DJs who cancelled or whose payment was declined are found before the radio
programming, not during it.

Window: next Monday 00:00 to the Tuesday after the following Monday 00:00 (Ibiza time), so it covers both the poster
week (Mon–Sun) and the Radio King week (Tue–Mon). START=YYYY-MM-DD (a Monday) overrides the start.

Only resident slots are checked. Guest slots are free and never removed for non-payment; supporter slots are paid
by donation and are only listed.

Matching a slot to a patron: the e-mail in the booking, then patreon-map.json / residents.json (page slug), then
the names (calendar title, "DJ Name", booking name) against the patron's names. Nothing is changed anywhere.

The report has names and payment states, so it is written to /tmp/report.json and the workflow encrypts it with
scripts/cleanup-pub.pem; the public log only shows counts."""
import datetime as dt, json, os, re, sys, html, hashlib
from zoneinfo import ZoneInfo
import requests

sys.path.insert(0, os.path.dirname(__file__))
from sync_patreon import members, nkey, expiry  # noqa: E402
from sync_calendar import session, CAL  # noqa: E402

TZ = ZoneInfo("Europe/Madrid")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def window():
    if os.environ.get("START"):
        start = dt.date.fromisoformat(os.environ["START"])
    else:
        today = dt.datetime.now(TZ).date()
        start = today + dt.timedelta(days=(7 - today.weekday()) % 7 or 7)
    a = dt.datetime.combine(start, dt.time(0), TZ)
    return a, a + dt.timedelta(days=8)


def text(desc):
    d = html.unescape(re.sub(r"<br\s*/?>|</p>", "\n", desc or ""))
    return re.sub(r"<[^>]+>", "", d)


def field(d, label):
    m = re.search(rf"^{label}\s*\n+(.+)$", d, re.M | re.I)
    return m.group(1).strip() if m else ""


def kind(d):
    first = d.strip().split("\n")[0].lower() if d.strip() else ""
    if "guest slot" in first:
        return "guest"
    if "supporter" in first:
        return "supporter"
    if "resident" in first or "resident" in d.lower()[:200]:
        return "resident"
    return "unknown"


def state(m, show_day):
    if m["charge_status"] == "Declined" or m["status"] == "declined_patron":
        return "declined", f"Zahlung abgelehnt (letzte Abbuchung {m['charge'] or '?'})"
    if m["status"] == "active_patron":
        return "ok", ""
    if m["status"] == "former_patron":
        ex = expiry(m)
        if ex and ex > show_day:
            return "ok", f"gekündigt, Mitgliedschaft läuft noch bis {ex}"
        return "cancelled", f"gekündigt, Mitgliedschaft endete {ex or '?'}"
    return "unknown", f"Patreon-Status {m['status'] or 'leer'}"


def main():
    a, b = window()
    tok = os.environ.get("PATREON_TOKEN")
    if not tok:
        print("PATREON_TOKEN missing"); sys.exit(1)
    ms = members(tok)
    by_mail = {}
    for m in ms:
        if m["email"]:
            by_mail.setdefault(m["email"], []).append(m)
    by_id = {m["id"]: m for m in ms}
    by_name = {}
    for m in ms:
        for n in m["names"]:
            if n and nkey(n):
                by_name.setdefault(nkey(n), []).append(m)
    pmap = json.load(open(os.path.join(ROOT, "patreon-map.json"), encoding="utf-8"))
    res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
    # booking e-mail -> Patreon member, for DJs who pay under another name and e-mail (e.g. Buzsik = "CEG").
    # Keys are the first 16 hex chars of sha256(booking e-mail) so no address is public.
    ap = os.path.join(ROOT, "slot-check-alias.json")
    alias = json.load(open(ap, encoding="utf-8")) if os.path.exists(ap) else {}
    slug_of = {}
    for r in res:
        slug_of[nkey(r["name"])] = r; slug_of[nkey(r["slug"])] = r

    s, _ = session()
    url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events"
    evs, page = [], None
    while True:
        p = {"timeMin": a.isoformat(), "timeMax": b.isoformat(), "singleEvents": "true", "orderBy": "startTime", "maxResults": 250}
        if page:
            p["pageToken"] = page
        d = s.get(url, params=p, timeout=30).json()
        evs += d.get("items", [])
        page = d.get("nextPageToken")
        if not page:
            break

    rows = []
    for e in evs:
        st = (e.get("start") or {}).get("dateTime")
        if not st or e.get("status") == "cancelled":
            continue
        start = dt.datetime.fromisoformat(st).astimezone(TZ)
        d = text(e.get("description"))
        k = kind(d)
        title = e.get("summary", "")
        row = {"start": start.strftime("%a %d.%m. %H:%M"), "day": start.date().isoformat(), "title": title, "kind": k,
               "link": e.get("htmlLink", ""), "id": e.get("id", "")}
        if k != "resident":
            rows.append(row); continue
        g = re.search(r"(?:Guest|resident)\s*•\s*(.*?)\s*\(([^)@\s]+@[^)\s]+)\)", d)
        mails = [g.group(2).lower()] if g else []
        mails += [x["email"].lower() for x in e.get("attendees", []) if not x.get("self") and x.get("email")]
        names = [title, field(d, "DJ Name"), g.group(1) if g else ""]
        row["booking"] = {"name": g.group(1) if g else "", "mail": mails[0] if mails else ""}
        page_r = next((slug_of[nkey(n)] for n in names if n and nkey(n) in slug_of), None)
        # every way that finds a patron counts; a paying one wins (one DJ can have an old and a new Patreon account)
        cands = []
        for x in mails:
            cands += [(m, "E-Mail") for m in by_mail.get(x, [])]
            mid = alias.get(hashlib.sha256(x.encode()).hexdigest()[:16])
            if mid in by_id:
                cands.append((by_id[mid], "hinterlegte Zweit-Adresse"))
        if page_r and pmap.get(page_r["slug"]) in by_id:
            cands.append((by_id[pmap[page_r["slug"]]], "Zuordnung patreon-map"))
        for n in names:
            cands += [(m, "Name") for m in (by_name.get(nkey(n), []) if n else [])]
        # "George Bell" books, Patreon says "George Bell DJ": the whole name inside the patron's name (6+ letters)
        for n in names:
            k = nkey(n) if n else ""
            if len(k) >= 6:
                cands += [(m, "Name ähnlich") for m in ms if any(k in nkey(nm) or (len(nkey(nm)) >= 6 and nkey(nm) in k) for nm in m["names"] if nm)]
        hit, how = None, ""
        for m, h in cands:
            if state(m, row["day"])[0] == "ok":
                hit, how = m, h; break
        if not hit and cands:
            hit, how = cands[0]
        if not hit or state(hit, row["day"])[0] != "ok":
            # loose hints for a person to check (e.g. "John Gabriel" pays as "Gabriel"): any patron sharing a name part
            parts = {nkey(w) for n in names + [x.split("@")[0] for x in mails] for w in re.split(r"[\s._\-]+", n or "") if len(nkey(w)) >= 4}
            parts -= {"music", "official", "deejay", "booking", "gmail"}
            hints = [m for m in ms if m is not hit and any(pt in nkey(nm) for pt in parts for nm in m["names"] if nm)]
            row["hints"] = [{"name": next((n for n in m["names"] if n), ""), "status": m["status"], "tier": m["tier"],
                             "state": state(m, row["day"])[0]} for m in hints[:6]]
        row["page"] = page_r["slug"] if page_r else ""
        row["page_active"] = bool(page_r and page_r.get("active"))
        if hit:
            row["status"], row["note"] = state(hit, row["day"])
            row["patron"] = {"name": next((n for n in hit["names"] if n), ""), "how": how, "tier": hit["tier"],
                             "patreon_status": hit["status"], "charge": hit["charge"], "charge_status": hit["charge_status"]}
        elif page_r and page_r.get("alwaysActive"):
            row["status"], row["note"] = "ok", "von Hand freigeschaltet (alwaysActive)"
        elif page_r and page_r.get("active"):
            row["status"], row["note"] = "ok", "Resident-Seite aktiv (Patreon-Abgleich der Website), Buchung selbst nicht zugeordnet"
        else:
            row["status"], row["note"] = "not_found", "kein Patreon-Mitglied zu E-Mail oder Namen gefunden"
        rows.append(row)

    flagged = [r for r in rows if r["kind"] == "resident" and r["status"] != "ok"]
    rep = {"window": [a.isoformat(), b.isoformat()], "created": dt.datetime.now(TZ).isoformat(timespec="minutes"),
           "counts": {k: sum(r["kind"] == k for r in rows) for k in ("resident", "guest", "supporter", "unknown")},
           "flagged": flagged, "unknown": [r for r in rows if r["kind"] == "unknown"], "all": rows}
    json.dump(rep, open("/tmp/report.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"window {a:%d.%m.} - {b:%d.%m.}: {len(rows)} slots {rep['counts']}, flagged resident slots: {len(flagged)}")


if __name__ == "__main__":
    main()
