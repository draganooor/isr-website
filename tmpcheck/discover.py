import sys, re, hashlib, json
sys.path.insert(0, "scripts")
import sync_calendar as sc
from paypal_donations import FS, _val
s, project = sc.session(); fs = FS(s, project)
def coll(name):
    token = None
    while True:
        r = s.get(f"{fs.base}/{name}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []): yield d["name"].rsplit("/",1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token: break
acc = dict(coll("access"))
for w in ["pako", "barba", "gabriel", "bob", "salina", "george", "bell", "bixo", "bk", "karazim", "sabsonic", "haiduk", "e9", "possekel", "shyama", "soundslike", "tyra", "alex-mac", "bonds", "carver", "souljan", "lp-remix", "pascall", "simone", "roggen", "mani", "daniel"]:
    hits = [(u[:6], a.get("slug"), a.get("name"), a.get("role"), a.get("disabled")) for u, a in acc.items() if w in (a.get("slug") or "").lower() or w in (a.get("name") or "").lower()]
    print("ACC", w, hits)
