"""One-off (19.12.2026, Dragan's card 21:03 UTC): new guest booking key for one guest, like bookLink() in admin/guests.js.
The key only goes into the encrypted report, never into the log in clear text."""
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
if not g or (g.get("email") or "").lower() != MAIL: print("guest not as expected, stopping"); sys.exit(1)
old = g.get("bookKey"); ob = fs.get(f"guestBook/{old}") if old else None
key = secrets.token_urlsafe(18)
fs.set(f"guestBook/{key}", {"gid": GID, "name": g.get("name") or "", "title": g.get("title") or "", "email": g["email"], "kind": "guest", "status": "open", "t": dt.datetime.now(dt.timezone.utc)}, merge=False)
fs.set(f"guests/{GID}", {"bookKey": key})
chk = fs.get(f"guestBook/{key}"); g2 = fs.get(f"guests/{GID}")
print("made:", chk.get("kind"), chk.get("status"), "| guest bookKey updated:", g2.get("bookKey") == key, "| old key status:", (ob or {}).get("status"), "| guest status:", g2.get("status"))
json.dump({"link": pp.SITE + "resident/?guest=" + key}, open("/tmp/report.json", "w"))
