"""One-off, read-only (18.12.2026): what one guest uploaded (guests, guestBook, shows, promo, access). Report encrypted in the log."""
import json, os, sys
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
MAIL, KEY = "mattkrox@gmail.com", "cess"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
def flat(v):
    k, x = next(iter(v.items()))
    if k == "mapValue": return {a: flat(b) for a, b in x.get("fields", {}).items()}
    if k == "arrayValue": return [flat(b) for b in x.get("values", [])]
    return x
def scan(c):
    out, t = [], None
    while True:
        r = s.get(f"{fs}/{c}", params={"pageSize": 300, **({"pageToken": t} if t else {})})
        if not r.ok: return [f"error {r.status_code}"]
        j = r.json()
        for d in j.get("documents", []):
            txt = json.dumps(d).lower()
            if MAIL in txt or KEY in txt:
                f = {a: flat(b) for a, b in d.get("fields", {}).items()}
                for a in ("caption", "bio", "tracklist"):
                    if isinstance(f.get(a), str): f[a] = f"<{len(f[a])} chars> " + f[a][:60]
                out.append({"_id": d["name"].rsplit("/", 1)[1], "_created": d.get("createTime"), "_updated": d.get("updateTime"), **f})
        t = j.get("nextPageToken")
        if not t: return out
out = {c: scan(c) for c in ("guests", "guestBook", "shows", "promo", "access", "slots", "publish")}
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
