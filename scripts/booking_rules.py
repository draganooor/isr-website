"""Server-side booking limits for Mission Control (Dragan 17.12.2026: "Ich muss sicher sein, dass jeder das bucht, was er
buchen darf"). Before, only the page in the browser checked the monthly limit and the hours of a resident's tier.

Writes, with the service account:
- bookrules/{uid} = {hours: {"1".."7": ["HH", …]}, max: {"YYYY-MM": n}}: hours per weekday and slots per month of the
  resident's Patreon tier / booking profile (+ prize-wheel extra slots), computed by booking_rules.mjs with portal/slots.js.
- bookcount/{uid}_{YYYY-MM} = {n}: the resident's bookings in that month, Mission Control slots plus calendar bookings
  (Koalendar, fixed slots; calbook/{uid}), past shows of the month included, like the limit shown in Mission Control.
firestore.rules lets a resident create a slot only on an hour of bookrules.hours, and only together with raising
bookcount by one to at most bookrules.max; a cancellation lowers it by one again (resident/app.js).
Counts are only lowered here when nobody booked or cancelled since the last run, so a booking made while this runs is
never forgotten. Runs every 5 minutes in the calendar sync, and once on its own when this file changes on main."""
import json, os, subprocess, sys
import datetime as dt

sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session, TZ
from paypal_donations import FS, _val

_SEEN = {}   # bookcount id -> value read in the last run
_RULES = {}  # uid -> last written rules
WHEEL_FROM = "2026-12-01"  # the prize wheel went live on 15.12.2026


def _all(s, fs, coll):
    token = None
    while True:
        r = s.get(f"{fs.base}/{coll}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            yield d["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token:
            break


def _enc(x):
    if isinstance(x, dict):
        return {"mapValue": {"fields": {k: _enc(v) for k, v in x.items()}}}
    if isinstance(x, list):
        return {"arrayValue": {"values": [_enc(v) for v in x]}}
    if isinstance(x, bool):
        return {"booleanValue": x}
    if isinstance(x, int):
        return {"integerValue": str(x)}
    return {"stringValue": str(x)}


def run(s, project):
    fs = FS(s, project)
    today = dt.datetime.now(TZ).date().isoformat()
    month0 = today[:7] + "-01"
    # prize-wheel extra slots never expire (Dragan 18.12.2026): bookings since the wheel started show how many are used
    since = min(month0, WHEEL_FROM)
    access = {u: {k: a.get(k) for k in ("tier", "profile", "profileBy", "role", "disabled", "disabledBy", "guestSlotFrom")} for u, a in _all(s, fs, "access")}
    cfg = fs.get("config/slots") or {}
    spins = [{k: f.get(k) for k in ("uid", "prize", "spun", "spunAt", "bonusMonth", "test")} for _, f in _all(s, fs, "spins")]
    booked = {}
    # prize-wheel extra slots need an active residency (Dragan 19.12.2026): when the Patreon sync locks a login (payment
    # declined, or a cancelled membership ran out), the resident's upcoming extra slots (slots/{id}.extra, set when the
    # booking went above the tier's limit) are cancelled; the calendar sync then removes the event. Unused credit stays
    # with the login and can be used again if the residency comes back.
    locked = {u for u, a in access.items() if a.get("disabled") and a.get("disabledBy") == "patreon"}
    dropped = 0
    for sid, f in _all(s, fs, "slots"):
        if f.get("extra") and f.get("uid") in locked and (f.get("date") or "") >= today:
            r = s.delete(f"{fs.base}/slots/{sid}", timeout=30); r.raise_for_status(); dropped += 1
            continue
        if f.get("uid") and not f.get("guestKey") and not f.get("blocked") and (f.get("date") or "") >= since:
            booked.setdefault(f["uid"], set()).add(sid)
    for uid, f in _all(s, fs, "calbook"):
        for x in f.get("items") or []:
            if (x.get("date") or "") >= since and not x.get("guest"):  # guest/supporter slots from before the residency don't count
                booked.setdefault(uid, set()).add(f"{x['date']}_{int(x['hour']):02d}")
    data = {"today": today, "access": access, "cfg": cfg, "spins": spins,
            "booked": {u: sorted(v[:10] for v in ids) for u, ids in booked.items()}}
    out = subprocess.run(["node", os.path.join(os.path.dirname(__file__), "booking_rules.mjs")], input=json.dumps(data, default=str),
                         capture_output=True, text=True, timeout=120)
    if out.returncode:
        raise RuntimeError("booking_rules.mjs: " + out.stderr[-500:])
    res = json.loads(out.stdout)
    wr = 0
    for uid, rule in res["rules"].items():
        if _RULES.get(uid) != rule:
            r = s.patch(f"{fs.base}/bookrules/{uid}", json={"fields": {"hours": _enc(rule["hours"]), "max": _enc(rule["max"])}}, timeout=30)
            r.raise_for_status(); _RULES[uid] = rule; wr += 1
    stored = {cid: int(f.get("n") or 0) for cid, f in _all(s, fs, "bookcount")}
    up = 0
    for cid, n in res["counts"].items():
        cur = stored.get(cid)
        # raise at once; lower only if the stored value did not change since the last run (no booking in between)
        if cur is None and n == 0:
            continue
        if cur is None or n > cur or (n < cur and _SEEN.get(cid) == cur):
            r = s.patch(f"{fs.base}/bookcount/{cid}", params={"updateMask.fieldPaths": "n"}, json={"fields": {"n": _enc(n)}}, timeout=30)
            r.raise_for_status(); up += 1; cur = n
        _SEEN[cid] = cur
    return f"booking rules: {len(res['rules'])} residents, {wr} rules written, {up} counts updated, {dropped} extra slots of locked logins cancelled"


if __name__ == "__main__":
    s, project = session()
    print(run(s, project))
