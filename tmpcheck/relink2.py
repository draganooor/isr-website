# One-off (20.12.2026), read only: imported form shows that have a Mission Control upload of the same DJ with the same
# title or within 1 day, and imported shows without any booking of the DJ within 1 day.
import sys, datetime as dt
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
from sync_patreon import nkey
s, project = sc.session()
A = ad.Archive(s, project)
today = dt.date.today().isoformat()
form = [(i, x) for i, x in A.query("shows", "status", "form") if (x.get("airDate") or "") >= today]
for i, x in form:
    for j, y in A.query("shows", "uid", x.get("uid")):
        if j == i or y.get("imported"): continue
        try: off = abs((dt.date.fromisoformat(y.get("airDate")) - dt.date.fromisoformat(x["airDate"])).days)
        except Exception: continue
        if nkey(y.get("title")) == nkey(x.get("title")) or off <= 1:
            print("DUP?", i, x.get("name"), x["airDate"], x.get("airTime"), x.get("title"), "| MC", j, y.get("status"), y.get("airDate"), y.get("airTime"), y.get("title"), "promoRow", y.get("promoRow"))
print("checked", len(form))
