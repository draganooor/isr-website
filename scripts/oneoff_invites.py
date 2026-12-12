"""One-off, read-only (12.12.2026): resident invitations sent to guests, and who became a resident. Encrypted report."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, sync_patreon as sp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents"
def fl(d): return {k: (list(v.values())[0] if v else None) for k, v in d.get("fields", {}).items()}
r = s.post(fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "mail"}], "where": {"fieldFilter": {"field": {"fieldPath": "kind"}, "op": "EQUAL", "value": {"stringValue": "guest-resident-invite"}}}}})
mails = [fl(x["document"]) for x in r.json() if x.get("document")]
inv = [{"to": m.get("to"), "t": m.get("t"), "state": (m.get("delivery") or {}).get("fields", {}).get("state", {}).get("stringValue") if isinstance(m.get("delivery"), dict) else None} for m in mails]
gs, t = [], None
while True:
    j = s.get(f"{fs}/guests", params={"pageSize": 300, **({"pageToken": t} if t else {})}).json()
    gs += [fl(d) for d in j.get("documents", [])]; t = j.get("nextPageToken")
    if not t: break
ms = sp.members(os.environ["PATREON_TOKEN"])
pm = {m["email"]: m for m in ms}
out = {"invites": [], "guests_with_inviteAt": sum(1 for g in gs if g.get("residentInviteAt"))}
name_of = {(g.get("email") or "").lower(): g.get("name") for g in gs}
for i in inv:
    e = (i["to"] or "").lower(); m = pm.get(e)
    out["invites"].append({"name": name_of.get(e), "t": i["t"], "state": i["state"], "patreon": ({"status": m["status"], "start": m["start"], "tier": m["tier"], "paying": sp.paying(m)} if m else None)})
json.dump(out, open("/tmp/report.json", "w"), indent=1, default=str); print("done")
