"""One-off, read-only (17.12.2026): country field of one guest submission."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"])
for em in ("nyurhouseparty@gmail.com", "Nyurhouseparty@gmail.com"):
    for i, g in fs.query("guests", "email", em):
        print("GUEST", i, {k: str(g.get(k))[:40] for k in ("name", "title", "country", "status", "imported", "genre", "t", "firstName")})
