"""After merge_login.py: kind, time and delivery state of mails queued for the login since the merge day, and the
login's last sign-in time. Prints no address, name, subject or text (the repository is public)."""
import datetime as dt, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS

s, project = session(); fs = FS(s, project)
acc = fs.query("access", "pid", os.environ["NEW_PID"].strip())
print("logins on the membership:", len(acc))
for u, a in acc:
    r = s.post(f"https://identitytoolkit.googleapis.com/v1/projects/{project}/accounts:lookup", json={"localId": [u]}, timeout=30); r.raise_for_status()
    x = (r.json().get("users") or [{}])[0]
    ts = lambda k: dt.datetime.fromtimestamp(int(x[k]) / 1000, dt.timezone.utc).isoformat()[:16] if x.get(k) else None
    print("last sign-in", ts("lastLoginAt"), "| password changed", ts("passwordUpdatedAt"), "| disabled", x.get("disabled", False))
    for _, m in fs.query("mail", "to", a["email"]):
        if str(m.get("t") or "") >= "2026-12-28":
            print("mail:", str(m.get("t"))[:16], m.get("kind"), (m.get("delivery") or {}).get("state"))
