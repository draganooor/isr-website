import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_dj_calendars import session
from notify_followers import val
s, project = session()
fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
def coll(name):
    out, tok = [], None
    while True:
        r = s.get(f"{fs}/{name}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30); r.raise_for_status()
        j = r.json(); out += [(d["name"].rsplit("/", 1)[1], {k: val(v) for k, v in d.get("fields", {}).items()}, d.get("updateTime")) for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok: return out
S = {"dj-jon-viz", "jon-viz"}
for c in ["access", "pages", "communityMembers", "slots", "calbook"]:
    try:
        for i, d, u in coll(c):
            if d.get("slug") in S or i in S:
                print(c, i[:6], u, {k: (v if k in ("slug","name","profile","tier","active","locked","start","date") else "…") for k, v in d.items()})
    except Exception as e: print(c, "ERR", e)
n = {x: 0 for x in S}
for i, d, u in coll("follows"):
    for sl in d.get("slugs") or []:
        if sl in S: n[sl] += 1
print("follows", n)
