# One-off (20.12.2026), third pass, read only: all shows of the DJs whose imported show is next to another show of theirs.
import sys
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
s, project = sc.session()
A = ad.Archive(s, project)
for sid in ("form-11173", "form-11537"):
    sh = A.get(f"shows/{sid}")
    for i, x in A.query("shows", "uid", sh.get("uid")):
        print(sid, "->", i, x.get("status"), x.get("airDate"), x.get("airTime"), x.get("title"), "imported" if x.get("imported") else "", "promoRow", x.get("promoRow"))
