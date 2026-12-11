"""One-off, read-only (11.12.2026): guest/supporter state of one guest. Encrypted report."""
import json, os
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
M = "bookings.yugothebishop@gmail.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
def fl(d): return {k: list(v.values())[0] if v else None for k, v in d.get("fields", {}).items()}
def q(coll, field, value):
    r = s.post(fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": coll}], "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "EQUAL", "value": {"stringValue": value}}}}})
    return [(x["document"]["name"].rsplit("/", 1)[1], fl(x["document"])) for x in r.json() if x.get("document")]
out = {"guests": q("guests", "email", M), "guestBook": q("guestBook", "email", M), "donations": q("donations", "email", M)}
gids = [g for g, _ in out["guests"]]
for g in gids: out.setdefault("guestBook_by_gid", []).extend(q("guestBook", "gid", g))
keys = {k for k, _ in out["guestBook"] + out.get("guestBook_by_gid", [])}
out["slots"] = [x for k in keys for x in q("slots", "guestKey", k)]
for g, f in out["guests"]:
    for k in ("audio", "photo", "caption", "bio", "message"): f.pop(k, None)
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
