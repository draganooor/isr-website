"""One-off (20.12.2026, Dragan's card 23:45 UTC): new supporter booking key for one guest, same tier as his December booking.
The key only goes into the encrypted report."""
import datetime as dt, json, os, secrets, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
GID, MAIL = "gs-1ybEUlqQu8Y5SAjtknrktyCYyP-Uhr6Gz", "mattkrox@gmail.com"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
g = fs.get(f"guests/{GID}")
if not g or (g.get("email") or "").lower() != MAIL or g.get("supporterKind") != "supporter-low": print("guest not as expected, stopping"); sys.exit(1)
old = fs.get(f"guestBook/{g['supporterKey']}") or {}
key = secrets.token_urlsafe(18)
fs.set(f"guestBook/{key}", {"gid": GID, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"], "kind": "supporter-low", "status": "open", "t": dt.datetime.now(dt.timezone.utc)}, merge=False)
fs.set(f"guests/{GID}", {"supporterKey": key})
chk = fs.get(f"guestBook/{key}"); g2 = fs.get(f"guests/{GID}")
print("made:", chk.get("kind"), chk.get("status"), "| supporterKey updated:", g2.get("supporterKey") == key, "| bookKey kept:", g2.get("bookKey") == g.get("bookKey"), "| old supporter key:", old.get("status"), old.get("slot"))
q = {"structuredQuery": {"from": [{"collectionId": "access"}], "where": {"fieldFilter": {"field": {"fieldPath": "gid"}, "op": "EQUAL", "value": {"stringValue": GID}}}}}
print("guest logins:", len([d for d in s.post(fs.base + ":runQuery", json=q).json() if d.get("document")]))
json.dump({"link": pp.SITE + "resident/?guest=" + key}, open("/tmp/report.json", "w"))
