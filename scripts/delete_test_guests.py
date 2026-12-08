"""Deletes test guest submissions completely (run by hand: Actions → "Delete test guests").

For every guest whose name matches one of NAMES exactly (case ignored) and that was NOT imported from the old Google
sheet (imported ones too with INCLUDE_IMPORTED=1, once their sheet rows are colored, else the import brings them back): the guests/ document, its uploaded mix and photo in Firebase Storage, its booking links (guestBook/), the hours
booked with them (slots/), the station-calendar events of those bookings and the mails to that address (mail/).
Google Drive copies are never touched. DRY_RUN=1 only lists what would be deleted."""
import os, sys, urllib.parse
import requests
from sync_calendar import session, val, CAL

NAMES = {n.strip().lower() for n in os.environ.get("NAMES", "").split(",") if n.strip()}
DRY = os.environ.get("DRY_RUN", "1") != "0"
IMPORTED = os.environ.get("INCLUDE_IMPORTED", "0") == "1"  # only after their sheet rows were colored (else they come back)
BUCKET = os.environ.get("BUCKET", "isr-chat.firebasestorage.app")


def query(s, fs, coll, field, value):
    q = {"structuredQuery": {"from": [{"collectionId": coll}], "where": {"fieldFilter": {
        "field": {"fieldPath": field}, "op": "EQUAL", "value": {"stringValue": value}}}}}
    r = s.post(fs + ":runQuery", json=q, timeout=30); r.raise_for_status()
    return [(d["document"]["name"].rsplit("/", 1)[1], {k: val(v) for k, v in d["document"].get("fields", {}).items()})
            for d in r.json() if d.get("document")]


def main():
    if not NAMES:
        sys.exit("NAMES is empty")
    s, project = session()
    fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
    ev = f"https://www.googleapis.com/calendar/v3/calendars/{urllib.parse.quote(CAL)}/events"
    todo = []  # (label, method, url)
    r = s.post(fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "guests"}]}}, timeout=60); r.raise_for_status()
    found = set()
    for d in r.json():
        if not d.get("document"):
            continue
        gid = d["document"]["name"].rsplit("/", 1)[1]
        g = {k: val(v) for k, v in d["document"].get("fields", {}).items()}
        if (g.get("name") or "").strip().lower() not in NAMES or (g.get("imported") and not IMPORTED):
            continue
        found.add(g["name"].strip().lower())
        print(f"guest {gid}: {g.get('name')} / {g.get('title')} / status {g.get('status')}")
        for p in (g.get("path"), g.get("photoPath")):
            if p:
                todo.append((f"  file {p}", "delete", f"https://storage.googleapis.com/storage/v1/b/{BUCKET}/o/{urllib.parse.quote(p, safe='')}"))
        cal = {g.get("calId")} - {None, ""}
        for key, b in query(s, fs, "guestBook", "gid", gid):
            todo.append((f"  booking link {key[:6]}… ({b.get('kind')}, {b.get('status')})", "delete", f"{fs}/guestBook/{key}"))
            for sid, sl in query(s, fs, "slots", "guestKey", key):
                todo.append((f"  booked hour {sid}", "delete", f"{fs}/slots/{sid}"))
        if g.get("email"):
            for it in s.get(ev, params={"q": g["email"], "singleEvents": "true", "maxResults": 50}, timeout=30).json().get("items", []):
                if "Booked on the ISR guest page" in (it.get("description") or ""):
                    cal.add(it["id"])
            for mid, m in query(s, fs, "mail", "to", g["email"]):
                if (m.get("kind") or "").startswith("guest"):
                    todo.append((f"  mail {m.get('kind')}", "delete", f"{fs}/mail/{mid}"))
        for c in cal:
            todo.append((f"  calendar event {c}", "delete", f"{ev}/{c}"))
        todo.append((f"  admin entry guests/{gid}", "delete", f"{fs}/guests/{gid}"))
    for label, m, url in todo:
        if DRY:
            print("would delete" + label[1:]); continue
        rr = s.request(m.upper(), url, timeout=30)
        print(("deleted" if rr.ok or rr.status_code in (404, 410) else f"FAILED {rr.status_code}") + label[1:])
    missing = NAMES - found
    if missing:
        print("not found (or imported, left alone):", ", ".join(sorted(missing)))


if __name__ == "__main__":
    main()
