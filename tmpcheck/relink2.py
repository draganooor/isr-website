# One-off (20.12.2026): four DJs sent the same show both with the old form and in Mission Control (same day and hour).
# The Mission Control upload is the real one: it takes over the imported copy's promotion row (a row we wrote gets its
# caption and photo from the upload via promoDirty; an old promotion-form row stays as it is), the copy is deleted.
import sys
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
s, project = sc.session()
A = ad.Archive(s, project)
for imp, mc in (("form-11356", "oVXocy2SNuA1P3M3Spy4"), ("form-11502", "fxSjGb35W0u9M4UH2VT1"),
                ("form-11534", "BxqQDiZdrI7tRCbhWbl5"), ("form-11538", "1YUH33CQhm8WuyExdiGQ")):
    x, y = A.get(f"shows/{imp}"), A.get(f"shows/{mc}")
    if not (x and y and x.get("imported") and x.get("uid") == y.get("uid") and (x.get("airDate"), x.get("airTime")) == (y.get("airDate"), y.get("airTime"))):
        print("skip", imp, mc); continue
    row = x.get("promoRow")
    if row and not y.get("promoRow"):
        A.patch(f"shows/{mc}", {"promoRow": row, "promoOldForm": True} if x.get("promoOldForm") else {"promoRow": row, "promoDirty": True})
    s.delete(f"{A.fs}/shows/{imp}", timeout=30).raise_for_status()
    print("done", x.get("name"), x.get("airDate"), x.get("airTime"), "row", row, "old form" if x.get("promoOldForm") else "ours -> caption from upload", "| copy deleted")
