import sys, json
sys.path.insert(0, "scripts")
from sync_calendar import session
from paypal_donations import FS, _val
s, project = session(); fs = FS(s, project)
def coll(name):
    token = None
    while True:
        r = s.get(f"{fs.base}/{name}", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            yield d["name"].rsplit("/",1)[1], {k: _val(v) for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token: break
out = {"access": {u: {k: f.get(k) for k in ("slug","name","tier","profile","profileBy","role","disabled")} for u, f in coll("access")},
       "slots": {i: {k: f.get(k) for k in ("uid","slug","name","date","hour","kind","guestKey","blocked","t")} for i, f in coll("slots")},
       "calbook": {u: f.get("items") or [] for u, f in coll("calbook")},
       "spins": [{k: f.get(k) for k in ("uid","prize","spun","spunAt","bonusMonth","test")} for _, f in coll("spins")],
       "cfg": fs.get("config/slots") or {}}
json.dump(out, open("/tmp/dump.json", "w"), default=str)
print("dumped", {k: len(v) for k, v in out.items()})
