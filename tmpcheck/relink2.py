# One-off (20.12.2026), read only apart from the Drive copy: the promo photo link of SuperF's upload for the poster run.
import sys
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
s, project = sc.session()
A = ad.Archive(s, project); assert A.connect()
conf = A.get("config/drive") or {}
y = A.get("shows/BxqQDiZdrI7tRCbhWbl5")
print("promo docs:", [(p.get("showDate"), bool(p.get("driveLink"))) for _, p in A.query("promo", "uid", y.get("uid"))])
print("PHOTO", y.get("name"), A.promo_photo(y, conf))
