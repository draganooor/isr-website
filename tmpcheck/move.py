import sys, os, datetime as dt
sys.path.insert(0, "scripts")
import sync_calendar as sc
from paypal_donations import FS
import form_import as fi
s, project = sc.session(); fs = FS(s, project)
print("moved:", fi.move_logins(s, fs))
print("calendar bookings:", fi.refresh_calbook(s, project, dt.datetime.now(sc.TZ)))
for u, a in fi._all(s, fs, "access"):
    if a.get("slug") == "john-gabriel":
        cb = fs.get(f"calbook/{u}") or {}
        print("JG calbook", cb.get("items"))
