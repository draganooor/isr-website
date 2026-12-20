# One-off (20.12.2026): DJ Scratch's imported show already has its poster from "1. Guest Promotion" row 104 -> link it there,
# copy that caption. Then (read only) list imported form shows whose day/hour is not one of the DJ's bookings.
import sys, datetime as dt
sys.path.insert(0, "scripts")
import sync_calendar as sc, archive_drive as ad
from sync_patreon import nkey
s, project = sc.session()
A = ad.Archive(s, project); assert A.connect()
cap = A.g.get(f"{ad.SHEETS}/v4/spreadsheets/{ad.GUEST_PROMO_SHEET_ID}/values/'Form Responses 1'!F104", timeout=30).json().get("values", [[""]])[0][0]
for sid, sh in A.query("shows", "promoRow", 252):
    if nkey(sh.get("name")) == "scratch" or "scratch" in nkey(sh.get("slug")):
        A.patch(f"shows/{sid}", {"promoRow": "G104", "promoOldForm": True, "caption": cap, "noPhoto": False})
        print("relinked", sid, sh.get("name"), sh.get("airDate"), sh.get("airTime"), "-> G104, caption", len(cap))
    else:
        print("skip", sid, sh.get("name"))
book = {}
for sid, f in A.query("slots", "uid", None) if False else []:
    pass
import requests
def all_docs(coll):
    tok = None
    while True:
        r = s.get(f"{A.fs}/{coll}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            yield d["name"].rsplit("/", 1)[1], {k: ad._val(v) for k, v in d.get("fields", {}).items()}
        tok = j.get("nextPageToken")
        if not tok: break
for sid, f in all_docs("slots"):
    if f.get("uid"): book.setdefault(f["uid"], set()).add((f.get("date"), int(f.get("hour") or 0)))
for u, f in all_docs("calbook"):
    for x in f.get("items") or []: book.setdefault(u, set()).add((x["date"], int(x["hour"])))
today = dt.date.today().isoformat()
for sid, sh in A.query("shows", "status", "form"):
    if (sh.get("airDate") or "") < today: continue
    h = int((sh.get("airTime") or "0:")[:2].strip(":") or 0)
    mine = book.get(sh.get("uid"), set())
    if (sh["airDate"], h) in mine: continue
    d0 = dt.date.fromisoformat(sh["airDate"])
    near = sorted((abs((dt.date.fromisoformat(d) - d0).days), d, hh) for d, hh in mine if abs((dt.date.fromisoformat(d) - d0).days) <= 2)
    print("MISMATCH", sid, sh.get("name"), sh["airDate"], sh.get("airTime"), "row", sh.get("promoRow"), "bookings near:", [(d, hh) for _, d, hh in near])
