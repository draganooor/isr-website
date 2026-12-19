"""One-off (Dragan 19.12.2026: "Du kannst die blockierten, von dir geklärten Chat-Nachrichten komplett entfernen").
Removes blocked chat messages whose follow-up case (communityFollowup, Instagram talk by Claude) has status "erledigt":
the blocked entry, the message itself (community/{ch}/msgs/{id}), its photo in Storage and the follow-up doc.
Open cases are not touched. Prints only ids, channels and statuses, never text (public log). DRY=1 only lists."""
import os, sys, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
from urllib.parse import unquote
import sync_calendar as c, paypal_donations as pp, community_followup as cf
import archive_drive

DRY = os.environ.get("DRY") == "1"
DONE = {"erledigt", "geklärt", "geklaert", "done"}
s, project = c.session(); fs = pp.FS(s, project)
blocked = cf.listall(fs, "communityBlocked")
follow = cf.listall(fs, "communityFollowup")
print(f"blocked entries: {len(blocked)}, follow-up cases: {len(follow)}, DRY={DRY}")
for bid, b in sorted(blocked.items(), key=lambda x: str(x[1].get("t"))):
    f = follow.get(bid)
    print("blocked", bid, b.get("ch"), str(b.get("t"))[:19], "by", b.get("by", "filter"), "msg" if b.get("msg") else "nomsg",
          "img" if b.get("img") else "", "| case:", (f or {}).get("status", "-") if f else "none", "result" if (f or {}).get("result") else "")
for fid, f in follow.items():
    if fid not in blocked:
        print("case without blocked entry", fid, f.get("ch"), "status", f.get("status"), "msg" if f.get("msg") else "nomsg")


def delete(path):
    r = s.delete(f"{fs.base}/{path}", timeout=30)
    print("  delete", path.split("/")[0], path.rsplit("/", 1)[-1], r.status_code)


n = 0
for fid, f in follow.items():
    if str(f.get("status") or "").strip().lower() not in DONE:
        continue
    b = blocked.get(fid) or {}
    ch, msg = b.get("ch") or f.get("ch"), b.get("msg") or f.get("msg")
    img = b.get("img") or ""
    if not msg and not b:
        img = ""
    if msg and ch:
        m = fs.get(f"community/{ch}/msgs/{msg}") or {}
        if m.get("ok") is True:
            print("  message", msg, "was released (ok), kept")
            msg = None
        else:
            im = m.get("img") if isinstance(m.get("img"), dict) else {}
            img = img or im.get("url") or ""
    print("remove case", fid, ch, "msg" if msg else "nomsg", "img" if img else "")
    n += 1
    if DRY:
        continue
    if msg and ch:
        delete(f"community/{ch}/msgs/{msg}")
    if img:
        mm = re.search(r"/o/([^?]+)", img)
        if mm:
            r = s.delete(f"{archive_drive.GCS}/storage/v1/b/{archive_drive.BUCKET}/o/{mm.group(1)}", timeout=30)
            print("  delete photo", r.status_code)
    if b:
        delete(f"communityBlocked/{fid}")
    delete(f"communityFollowup/{fid}")
print("cases removed" if not DRY else "cases to remove", n)
