"""Paid push messages of the DJs (pushes/{id}, scripts/paypal_push.py) also go to the new ISR app (app/, Dragan 24.12.2026).

Until now ISR scheduled every paid push in the Radio King app (push queue on the server). The new app replaces it in the
stores, so each booked push (status "paid" or "scheduled") is also sent to every install of the new app
(appDevices/{token}, written by app-bridge.js) right at the show start (pushes/{id}.start). The Radio King push keeps
running during the switch, so the old app's users still get it; a phone has only one of the two apps (same store entry).

Text 1:1 as the DJ wrote it (copy & paste rule), title "Ibiza Stardust Radio"; a tap opens the app and starts the radio.
Sent once: pushes/{id}.appSent (time) and appDevices (number reached). Checked every minute in the calendar sync loop;
a push whose start is more than LATE minutes ago is no longer sent (better none than one for a show long over).
"""
import datetime as dt
import app_push
import paypal_donations as pp
from paypal_push import all_docs

FCM = "https://fcm.googleapis.com/v1/projects/{}/messages:send"
LATE = 20          # minutes after the show start
TITLE = "Ibiza Stardust Radio"


def due(pushes, now):
    out = []
    for pid, p in pushes:
        if p.get("status") not in ("paid", "scheduled") or p.get("appSent") or not p.get("text") or not p.get("start"):
            continue
        try:
            start = dt.datetime.fromisoformat(str(p["start"]).replace("Z", "+00:00"))
        except ValueError:
            continue
        if start.tzinfo is None:
            continue
        if start <= now < start + dt.timedelta(minutes=LATE):
            out.append((pid, p))
    return out


def run(s, project, dry=False):
    fs = pp.FS(s, project)
    now = dt.datetime.now(dt.timezone.utc)
    todo = due(all_docs(fs, "pushes"), now)
    if not todo:
        return "app show push: nothing new"
    devices = [d.get("token") or k for k, d in all_docs(fs, "appDevices")]
    devices = [t for t in dict.fromkeys(devices) if isinstance(t, str) and t]
    lines, dead = [], set()
    for pid, p in todo:
        if not dry:  # mark first: a crash halfway must never send the same push twice
            fs.set(f"pushes/{pid}", {"appSent": now, "appDevices": 0})
        sent = 0
        for tok in devices:
            if tok in dead:
                continue
            msg = app_push.message(app_push.APP_PREFIX + tok, TITLE, str(p["text"]), ttl=LATE * 60, url="/", play=True,
                                   tag="isr-show", data={"kind": "show", "push": pid})
            if dry:
                sent += 1; continue
            r = s.post(FCM.format(project), json={"message": msg}, timeout=30)
            if r.ok:
                sent += 1
            elif r.status_code == 404 or "UNREGISTERED" in r.text or ("INVALID_ARGUMENT" in r.text and "token" in r.text.lower()):
                dead.add(tok)
            else:
                print("app show push: FCM error", r.status_code, r.text[:300])
        if not dry:
            fs.set(f"pushes/{pid}", {"appDevices": sent})
        lines.append(f"{pid}: {sent} device(s)")
    for tok in dead:  # app uninstalled or token replaced
        if not dry:
            s.delete(f"{fs.base}/appDevices/{tok}", timeout=30)
    return "app show push: " + "; ".join(lines) + (f"; {len(dead)} dead token(s) removed" if dead else "")
