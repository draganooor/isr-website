"""Build schedule.json from today up to and including next Monday (Ibiza time) from the
station's Google Calendar (secret iCal address in the ICS_URL repository secret).
Only the DJ name, start, end and slot type are published. Descriptions, e-mails and
other private details from the calendar are never written out."""
import datetime as dt, json, os, re, sys
from zoneinfo import ZoneInfo
import requests, icalendar, recurring_ical_events

TZ = ZoneInfo("Europe/Madrid")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def main():
    urls = os.environ.get("ICS_URL", "").split()
    if not urls:
        print("ICS_URL secret is not set; skipping"); return
    # from today up to and including next Monday
    today = dt.datetime.now(TZ).date()
    next_monday = today + dt.timedelta(days=7 - today.weekday())
    days = [(today + dt.timedelta(days=i)).isoformat() for i in range((next_monday - today).days + 1)]
    start = dt.datetime.combine(today, dt.time(0), TZ)
    end = dt.datetime.combine(next_monday + dt.timedelta(days=1), dt.time(0), TZ)
    out, events = [], []
    for url in urls:  # several calendars can be listed, separated by spaces
        cal = icalendar.Calendar.from_ical(requests.get(url, timeout=30).content)
        events += recurring_ical_events.of(cal).between(start, end)
    for ev in events:
        s, e = ev.get("DTSTART").dt, ev.get("DTEND").dt if ev.get("DTEND") else None
        if not isinstance(s, dt.datetime):
            continue  # skip all-day entries
        s = s.astimezone(TZ); e = (e.astimezone(TZ) if isinstance(e, dt.datetime) else s + dt.timedelta(hours=1))
        name = " ".join(str(ev.get("SUMMARY", "")).split())
        if not name or str(ev.get("STATUS", "")).upper() == "CANCELLED":
            continue
        desc = str(ev.get("DESCRIPTION", ""))
        kind = "Resident" if re.search(r"resident", desc, re.I) else ("Guest" if re.search(r"guest", desc, re.I) else "")
        out.append({"name": name[:80], "start": s.isoformat(), "end": e.isoformat(), "type": kind})
    out.sort(key=lambda x: x["start"])
    json.dump({"days": days, "tz": "Europe/Madrid", "slots": out},
              open(os.path.join(ROOT, "schedule.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("slots:", len(out), "days:", days[0], "to", days[-1])

if __name__ == "__main__":
    main()
