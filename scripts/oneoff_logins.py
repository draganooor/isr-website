"""One-off (17.12.2026): counts only. Mission Control logins: auth users with password / signed in (total, today), access docs, launch mail delivery."""
import datetime as dt, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"]); P = info["project_id"]
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
users, tok = [], None
while True:
    r = s.get(f"https://identitytoolkit.googleapis.com/v1/projects/{P}/accounts:batchGet", params={"maxResults": 1000, **({"nextPageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
    users += j.get("users", []); tok = j.get("nextPageToken")
    if not tok: break
today = dt.datetime(2026, 12, 17, tzinfo=dt.timezone.utc).timestamp() * 1000
since = dt.datetime(2026, 12, 17, 18, 30, tzinfo=dt.timezone.utc).timestamp() * 1000
pw = [u for u in users if u.get("passwordHash") or any(p.get("providerId") == "password" for p in u.get("providerUserInfo", []))]
signed = [u for u in users if u.get("lastLoginAt")]
print("AUTH users", len(users), "with password", len(pw), "ever signed in", len(signed))
print("signed in today", sum(1 for u in users if float(u.get("lastLoginAt", 0)) >= today), "since 19:30 Ibiza", sum(1 for u in users if float(u.get("lastLoginAt", 0)) >= since))
print("created today", sum(1 for u in users if float(u.get("createdAt", 0)) >= today), "pw changed since 19:30", sum(1 for u in users if float(u.get("passwordUpdatedAt", 0)) >= since))
f = pp.FS(s, P)
acc = []; tok = None
while True:
    r = s.get(f"{f.base}/access", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
    acc += j.get("documents", []); tok = j.get("nextPageToken")
    if not tok: break
dis = sum(1 for d in acc if d.get("fields", {}).get("disabled", {}).get("booleanValue"))
new = sum(1 for d in acc if d.get("fields", {}).get("isNew", {}).get("booleanValue"))
ids = {d["name"].rsplit("/", 1)[1] for d in acc if not d.get("fields", {}).get("disabled", {}).get("booleanValue")}
uid = {u["localId"]: u for u in users}
act = [uid[i] for i in ids if i in uid]
print("ACCESS docs", len(acc), "active", len(acc) - dis, "disabled", dis, "isNew", new)
print("ACTIVE signed in ever", sum(1 for u in act if u.get("lastLoginAt")), "today", sum(1 for u in act if float(u.get("lastLoginAt", 0)) >= today), "since 19:30", sum(1 for u in act if float(u.get("lastLoginAt", 0)) >= since))
pw_new = [u for u in act if float(u.get("passwordUpdatedAt", 0)) >= since]
first = [u for u in pw_new if float(u.get("lastLoginAt", 0)) >= since]
print("FIRST since 19:30 (password set + signed in):", len(first), "password set since 19:30:", len(pw_new))
print("ACTIVE password set before 19:30:", sum(1 for u in act if 0 < float(u.get("passwordUpdatedAt", 0)) < since))
