"""Read-only: all spins of the prize wheel (who won what, when). Writes /tmp/report.json, encrypted by the workflow."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import paypal_donations as pp
from sync_calendar import session

s, project = session()
fs = pp.FS(s, project)


def coll(name):
    out, tok = {}, None
    while True:
        r = s.get(f"{fs.base}/{name}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            out[d["name"].rsplit("/", 1)[1]] = {k: pp._val(v) for k, v in d.get("fields", {}).items()}
        tok = j.get("nextPageToken")
        if not tok:
            return out


F = ("uid", "slug", "name", "month", "prize", "spun", "spunAt", "test", "charge", "until", "status")
A = ("name", "slug", "role", "disabled", "test")
spins = {k: {f: v[f] for f in F if f in v} for k, v in coll("spins").items()}
uids = {v.get("uid") for v in spins.values()}
access = {k: {f: v[f] for f in A if f in v} for k, v in coll("access").items() if k in uids}
json.dump({"spins": spins, "access": access}, open("/tmp/report.json", "w"))
print("spins:", len(spins))
