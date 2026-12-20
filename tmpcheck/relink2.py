# One-off (20.12.2026): rows 236 (Mr TAFFU) and 249 (SuperF) were written for the imported copies, without caption; the
# Mission Control uploads that replaced them have the caption -> promoDirty writes it into C of their row.
import sys
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
s, project = sc.session()
A = ad.Archive(s, project)
for mc, row in (("oVXocy2SNuA1P3M3Spy4", 236), ("BxqQDiZdrI7tRCbhWbl5", 249)):
    y = A.get(f"shows/{mc}")
    print(mc, repr(y.get("promoRow")), bool(y.get("caption")))
    if str(y.get("promoRow")) == str(row) and y.get("caption"):
        A.patch(f"shows/{mc}", {"promoDirty": True, "promoOldForm": False})
        print("dirty", y.get("name"), row, "caption", len(y.get("caption")))
