"""Reserves (or frees) one hour on the booking calendar, like "Slot sperren" on the admin page (run: Actions → "Reserve slot").

Used when Dragan agrees to hold an hour for someone, e.g. a supporter who asked for a particular date. The hour becomes
slots/<date>_<HH> with blocked=true, so nobody can book it; the admin list shows it as "gesperrt" with the name.
ACTION=reserve fails if the hour is already booked or reserved. ACTION=release deletes the reservation (never a real
booking). DATE is yyyy-mm-dd, HOUR 0-23, both Ibiza time."""
import os, re, sys, datetime as dt
from sync_calendar import session, val

DATE, HOUR = os.environ.get("DATE", "").strip(), os.environ.get("HOUR", "").strip()
NAME, ACTION = os.environ.get("NAME", "").strip(), os.environ.get("ACTION", "reserve").strip()


def main():
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", DATE) or not HOUR.isdigit() or not 0 <= int(HOUR) <= 23:
        sys.exit("DATE must be yyyy-mm-dd and HOUR 0-23")
    dt.date.fromisoformat(DATE)
    hour = f"{int(HOUR):02d}"
    s, project = session()
    fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
    url = f"{fs}/slots/{DATE}_{hour}"
    cur = s.get(url, timeout=30)
    if ACTION == "release":
        if cur.status_code == 404:
            return print(f"{DATE} {hour}:00 is not reserved")
        cur.raise_for_status()
        if not val(cur.json()["fields"].get("blocked", {"booleanValue": False})):
            sys.exit(f"{DATE} {hour}:00 is a real booking, not a reservation; not touched")
        s.delete(url, timeout=30).raise_for_status()
        return print(f"released {DATE} {hour}:00")
    if not NAME:
        sys.exit("NAME is empty")
    if cur.status_code != 404:
        cur.raise_for_status(); f = cur.json().get("fields", {})
        sys.exit(f"{DATE} {hour}:00 is already taken: {val(f.get('name', {'stringValue': '?'}))}")
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    doc = {"fields": {"blocked": {"booleanValue": True}, "date": {"stringValue": DATE}, "hour": {"stringValue": hour},
                      "name": {"stringValue": "Gesperrt"}, "reservedFor": {"stringValue": NAME}, "t": {"timestampValue": now}}}
    s.patch(url, params={"currentDocument.exists": "false"}, json=doc, timeout=30).raise_for_status()
    print(f"reserved {DATE} {hour}:00 for {NAME}")


if __name__ == "__main__":
    main()
