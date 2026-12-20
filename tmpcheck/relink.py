# One-off (20.12.2026): three promotion rows were written for shows that already had a poster from an old promotion-form row
# (the form day differed from the booked day). Link each show to its old row and take that row's caption, so Mission
# Control does not ask the DJ for a caption. The duplicate rows stay in the sheet (the poster run marked them yellow).
import os, sys
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
s, project = sc.session()
A = ad.Archive(s, project); assert A.connect()
conf = A.get("config/drive") or {}
A.sheet, A.tab = conf.get("promoSheetId") or ad.PROMO_SHEET_ID, "'" + (conf.get("promoSheetTab") or ad.SHEET_TAB) + "'"
for dup, old, who in ((235, 228, "smbeats"), (237, 179, "simonep"), (238, 218, "liiiv")):
    hits = A.query("shows", "promoRow", dup)
    cap = A.g.get(f"{ad.SHEETS}/v4/spreadsheets/{A.sheet}/values/{A.tab}!C{old}", timeout=30).json().get("values", [[""]])[0][0]
    from sync_patreon import nkey
    for sid, sh in hits:
        if nkey(sh.get("name")) != who and nkey(sh.get("slug")) != who:
            print("skip", sid, sh.get("name")); continue
        A.patch(f"shows/{sid}", {"promoRow": old, "promoOldForm": True, "caption": cap, "noPhoto": False})
        print("relinked", sid, sh.get("name"), sh.get("airDate"), dup, "->", old, "caption", len(cap))
    if not hits:
        print("no show with row", dup)
