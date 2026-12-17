import hashlib, sys, json
sys.path.insert(0, "scripts")
from sync_calendar import session
from paypal_donations import FS
H = "c43249f523ea4792148e3f346088f28e15e53541d493c6c189a27dc5af3580b3"
hh = lambda e: hashlib.sha256((e or "").lower().encode()).hexdigest()
s, project = session(); fs = FS(s, project)
def coll(name):
    token = None
    while True:
        r = s.get(f"{fs.base}/{name}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            f = {k: (v.get("stringValue") if "stringValue" in v else v.get("booleanValue")) for k, v in d.get("fields", {}).items()}
            yield d["name"].rsplit("/",1)[1], f
        token = j.get("nextPageToken")
        if not token: break
def hit(f):
    n = (f.get("name") or "").lower(); sl = f.get("slug") or ""
    return hh(f.get("email")) == H or "storm" in n or "mongiovi" in n or "mongiovi" in sl or "storm" in sl
slugs = set()
for c in ("access", "communityMembers", "requests"):
    for uid, f in coll(c):
        if hit(f):
            slugs.add(f.get("slug"))
            print(c.upper(), uid[:6], {k: f.get(k) for k in ("slug","name","via","isNew","role","wasGuest","disabled","disabledBy","profileBy") if k in f}, "mailMatch", hh(f.get("email")) == H)
for sl in slugs:
    p = fs.get(f"pages/{sl}") or {}
    print("PAGE", sl, {k: p.get(k) for k in ("name","slug")}, "hasBio", bool(p.get("bio")), "hasPhoto", bool(p.get("photoUrl")))
