# One-off (21.12.2026), read only: future shows with a post time chosen in Mission Control and their promotion row.
import sys, datetime as dt
sys.path.insert(0, "scripts")
import sync_calendar as sc
from paypal_donations import FS
s, project = sc.session()
fs = FS(s, project)
today = dt.date.today().isoformat()
for st in ("new", "form"):
    for d, x in fs.query("shows", "status", st):
        if (x.get("airDate") or "") >= today and x.get("postAt"):
            print("ROW", x.get("promoRow"), "|", x.get("name"), "|", x.get("airDate"), x.get("airTime"), "| postAt", x.get("postAt"), "| old", x.get("promoOldForm"), "|", st)
