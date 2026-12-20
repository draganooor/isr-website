# One-off (20.12.2026), fourth pass: DJ Scratch uploaded "Ethereal Light" in Mission Control (24.12. 03:00, the booking);
# the imported form copy form-11537 is a duplicate -> delete it; link the upload to its poster row "1. Guest Promotion" 104.
import sys
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
s, project = sc.session()
A = ad.Archive(s, project)
dup, up = A.get("shows/form-11537"), A.get("shows/qTRgdyCBkEZJdzHkZwoR")
assert dup and dup.get("imported") and up and up.get("uid") == dup.get("uid") and up.get("title") == dup.get("title")
A.patch("shows/qTRgdyCBkEZJdzHkZwoR", {"promoRow": "G104", "promoOldForm": True})
r = s.delete(f"{A.fs}/shows/form-11537", timeout=30); r.raise_for_status()
print("done: form-11537 deleted, upload linked to G104")
