# One-off (20.12.2026), read only: for every resident login, the DJ names the DJ typed themselves elsewhere (Koalendar
# "DJ Name" in calendar events by booking e-mail, old upload/promotion forms by e-mail), to check the login's name
# (Dragan: the name in Mission Control must be exactly the DJ name). Written to /tmp/audit.json, encrypted in the workflow.
import sys, json, re, datetime as dt, collections, requests
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
s, project = sc.session()
A = ad.Archive(s, project); assert A.connect()
def all_docs(coll):
    tok = None
    while True:
        r = s.get(f"{A.fs}/{coll}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            yield d["name"].rsplit("/", 1)[1], {k: ad._val(v) for k, v in d.get("fields", {}).items()}
        tok = j.get("nextPageToken")
        if not tok: break
acc = {u: a for u, a in all_docs("access") if a.get("role") != "guest"}
names = collections.defaultdict(list)  # mail -> [(source, name, date)]
now = dt.datetime.now(sc.TZ)
ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(sc.CAL)}/events"
tok = None; nev = 0
while True:
    r = s.get(ev_url, params={"timeMin": (now - dt.timedelta(days=500)).isoformat(), "timeMax": (now + dt.timedelta(days=400)).isoformat(),
                              "singleEvents": "true", "maxResults": 2500, **({"pageToken": tok} if tok else {})}, timeout=60)
    r.raise_for_status(); j = r.json()
    for e in j.get("items", []):
        desc = e.get("description", "") or ""
        m = re.search(r"Guest\s*•[^(\n]*\(([^)\s]+@[^)\s]+)\)", desc)
        n = re.search(r"DJ Name\s*\n\s*([^\n]+)", desc)
        if m:
            nev += 1
            names[m.group(1).strip().lower()].append(("cal", (n.group(1) if n else e.get("summary", "")).strip(), e["start"].get("dateTime", "")[:10]))
    tok = j.get("nextPageToken")
    if not tok: break
def sheet(sid, tab, rng):
    r = A.g.get(f"{ad.SHEETS}/v4/spreadsheets/{sid}/values/{tab}!{rng}", timeout=90)
    return r.json().get("values", [])[1:] if r.ok else []
for row in sheet(ad.SHEET_ID, "'Form Responses 1'", "A:L"):
    row = (row + [""] * 12)[:12]
    if row[8] and not row[11]: names[row[8].strip().lower()].append(("upload", row[1].strip(), row[0][:10]))
for row in sheet(ad.PROMO_SHEET_ID, "'Form Responses 1'", "A:L"):
    row = (row + [""] * 12)[:12]
    if row[1] and row[11] != "Mission Control": names[row[1].strip().lower()].append(("promo", row[4].strip(), row[0][:10]))
for row in sheet(ad.GUEST_PROMO_SHEET_ID, "'Form Responses 1'", "A:G"):
    row = (row + [""] * 7)[:7]
    if row[1]: names[row[1].strip().lower()].append(("guestpromo", row[2].strip(), row[0][:10]))
for row in sheet(ad.GUEST_SHEET_ID, "'Form Responses 1'", "A:P"):
    row = (row + [""] * 16)[:16]
    for c in row:
        pass
pages = {r["slug"]: r.get("name") for r in json.load(open("residents.json"))}
out = []
for u, a in acc.items():
    mail = (a.get("email") or "").strip().lower()
    out.append({"uid": u, "slug": a.get("slug"), "name": a.get("name"), "email": mail, "isNew": a.get("isNew"), "page": pages.get(a.get("slug")),
                "pid": a.get("pid"), "seen": names.get(mail, [])})
json.dump(out, open("/tmp/audit.json", "w"), ensure_ascii=False)
print("logins", len(out), "calendar events with mail", nev)
