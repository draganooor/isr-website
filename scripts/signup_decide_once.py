"""One-off (16.12.2026): Dragan's decision on two self sign-ups. Simone P: not linked, mail pointing to his existing login.
MNLO: declined with the usual decline mail (same as the admin button)."""
import json, os, subprocess, sys, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS
m = json.loads(subprocess.run(["node", "scripts/signup_mails_once.mjs"], capture_output=True, text=True, check=True).stdout)
s, project = session(); fs = FS(s, project); now = dt.datetime.now(dt.timezone.utc)
todo = [("YwQFMo1BfLcaHzK4F2deDvnx7CL2", "deep.tech.loop@gmail.com", "closed-existing-login", m["simone"], "access-existing"),
        ("uK5BZH2fOHP7MPZlLqsSbJoadCu2", "emanuelpsantos96@gmail.com", "declined", m["mnlo"], "access-declined")]
for uid, mail, status, msg, kind in todo:
    q = fs.get(f"requests/{uid}")
    if not q or q.get("status") != "pending" or q.get("email") != mail:
        print("skip", uid, q and q.get("status")); continue
    fs.set(f"requests/{uid}", {"status": status, "doneAt": now})
    fs.add("mail", {"to": mail, "message": msg, "kind": kind, "t": now})
    print("done", uid, status)
print("pending now:", len(fs.query("requests", "status", "pending")))
