import sys, re, json, datetime as dt
sys.path.insert(0, "scripts")
import requests
import sync_calendar as sc
from paypal_donations import FS, _val
import archive_drive
s, project = sc.session(); fs = FS(s, project)
now = dt.datetime.now(sc.TZ); today = now.date().isoformat()
def coll(name):
    token = None
    while True:
        r = s.get(f"{fs.base}/{name}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []): yield d["name"].rsplit("/",1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token: break
acc = dict(coll("access")); cal = dict(coll("calbook")); slots = dict(coll("slots"))
print("ACCESS", len(acc), "CALBOOK", len(cal))
# 1. calendar: future resident events and whether they reach Mission Control
ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(sc.CAL)}/events"
allev, token = [], None
while True:
    r = s.get(ev_url, params={"timeMin": now.isoformat(), "timeMax": (now + dt.timedelta(weeks=30)).isoformat(), "singleEvents": "true", "maxResults": 2500, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
    j = r.json(); allev += j.get("items", []); token = j.get("nextPageToken")
    if not token: break
inmc = set()
for u, f in cal.items():
    for x in f.get("items") or []: inmc.add((u, x["date"], int(x["hour"])))
kinds = {}; miss = []
for e in allev:
    if e.get("status") == "cancelled" or "dateTime" not in e.get("start", {}): continue
    desc = e.get("description", "") or ""; a = dt.datetime.fromisoformat(e["start"]["dateTime"]).astimezone(sc.TZ)
    priv = e.get("extendedProperties", {}).get("private", {})
    if priv.get("isrSlot"): k = "MC"
    elif re.search(r"Event\s*•\s*resident", desc, re.I): k = "koalendar-resident"
    elif e.get("colorId") == "8" and "Guest slot" not in desc: k = "fixed-black"
    elif re.search(r"Guest slot", desc, re.I): k = "guest"
    elif re.search(r"Supporter", desc, re.I): k = "supporter"
    else: k = "other"
    kinds[k] = kinds.get(k, 0) + 1
    if k in ("koalendar-resident", "fixed-black"):
        hit = any((u, a.date().isoformat(), a.hour) in inmc for u in cal)
        if not hit: miss.append((a.strftime("%Y-%m-%d %H:%M"), e.get("summary"), k, re.sub(r"\(.*?@.*?\)", "(mail)", desc[:120]).replace("\n", " | ")))
    if k == "other": print("OTHER", a.strftime("%Y-%m-%d %H:%M"), e.get("summary"), "color", e.get("colorId"), desc[:60].replace("\n"," | "))
print("EVENT KINDS", kinds)
print("UNMATCHED resident events:", len(miss))
for m in sorted(miss): print("MISS", *m)
# 2. sheet "4. Resident Upload": future shows
A = archive_drive.Archive(s, project)
tok = A.connect()
print("google connected:", bool(tok or A.g.headers.get("Authorization")))
conf = A.get("config/drive") or {}
sheet, tab = conf.get("sheetId") or archive_drive.SHEET_ID, "'" + (conf.get("sheetTab") or archive_drive.SHEET_TAB) + "'"
r = A.g.get(f"{archive_drive.SHEETS}/v4/spreadsheets/{sheet}/values/{tab}!A:M", timeout=60); r.raise_for_status()
rows = r.json().get("values", [])
print("HEADER", rows[0])
fut = []
for i, row in enumerate(rows[1:], start=2):
    row = (row + [""] * 13)[:13]
    m = re.match(r"^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})", row[4]) or None
    if not m:
        m2 = re.match(r"^\s*(\d{4})-(\d{2})-(\d{2})", row[4])
        day = m2 and f"{m2.group(1)}-{m2.group(2)}-{m2.group(3)}"
    else: day = f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    if day and day >= today: fut.append((i, day, row))
print("SHEET rows", len(rows) - 1, "future", len(fut))
shows = dict(coll("shows"))
byrow = {int(x.get("sheetRow") or 0) for x in shows.values() if x.get("sheetRow")}
mails = {(a.get("email") or "").lower(): u for u, a in acc.items()}
for i, day, row in fut:
    who = mails.get((row[8] or "").strip().lower())
    print("FUT", i, day, row[5], "|", row[1], "|", row[3][:40], "| fromMC" if i in byrow or row[11] else "", "| mailcol8 match" if who else "| no mail match", "| L/M:", row[11][:10] if row[11] else "", row[12])
