"""One-off (26.12.2026): test push to the ISR app devices registered in the last 90 minutes (Dragan's test phone after
the store update, app not opened). Prints counts only (public repo)."""
import datetime as dt, sys
sys.path.insert(0, "scripts")
from sync_calendar import session
import app_push
import paypal_donations as pp
from paypal_push import all_docs

s, project = session()
fs = pp.FS(s, project)
now = dt.datetime.now(dt.timezone.utc)
devs = all_docs(fs, "appDevices")
print("appDevices total:", len(devs))
for k, d in sorted(devs, key=lambda x: str(x[1].get("t"))):
    print("device", d.get("platform"), d.get("lang"), d.get("tz"), d.get("t"), "token-end", (d.get("token") or k)[-4:])
sys.exit(0)
recent = []
for k, d in devs:
    t = d.get("t")
    try:
        when = dt.datetime.fromisoformat(str(t).replace("Z", "+00:00"))
    except Exception:
        continue
    if now - when < dt.timedelta(minutes=90) and d.get("platform") == "android":
        recent.append(d.get("token") or k)
print("android devices registered in the last 90 min:", len(recent))
# the new app is not public yet: every entry is a test phone (Dragan's after the update, earlier test installs)
if not recent or len(recent) > 5:
    print("unexpected number of devices: nothing sent"); sys.exit(0)
for tok in recent:
    msg = app_push.message(app_push.APP_PREFIX + tok, "Ibiza Stardust Radio",
                           "Test: push after the update, app not opened yet", ttl=3600, url="/", play=True, tag="isr-test")
    r = s.post(f"https://fcm.googleapis.com/v1/projects/{project}/messages:send", json={"message": msg}, timeout=30)
    print("FCM:", r.status_code, "ok" if r.ok else r.text[:200])
