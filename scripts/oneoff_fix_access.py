"""One-off (16.12.2026, Dragan's OK 19:33 UTC): point Messy Jordan's login (made from his new Patreon email) at his page."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
UID = "AOmXwhlu5bVrWTsHYDX2AFDtsIz2"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
a = fs.get(f"access/{UID}"); print("before:", {k: a.get(k) for k in ("slug", "name", "isNew", "disabled", "pid")})
if a.get("slug") != "urban-house-music" or a.get("pid") != "4e41a7b9-6b84-44e7-bfdf-7e5dbaedd8b0": print("unexpected, stopping"); sys.exit(1)
if fs.query("access", "slug", "messy-jordan"): print("messy-jordan already has a login, stopping"); sys.exit(1)
fs.set(f"access/{UID}", {"slug": "messy-jordan", "name": "Messy Jordan", "isNew": False})
a = fs.get(f"access/{UID}"); print("after:", {k: a.get(k) for k in ("slug", "name", "isNew", "disabled", "pid")})
