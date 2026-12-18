"""One-off (18.12.2026, Dragan chose 'Mergen und Mail senden'): once the calendar sync chain runs the code of PR 356,
move DJ SABsonic's login to her Gmail address (emailBy admin) and send her the instructions from residents@."""
import datetime as dt, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
OLD, NEW, SLUG, MERGED = "4gp4y9zcgz@privaterelay.appleid.com", "sabine.haiduk@gmail.com", "dj-sabsonic", "2026-12-18T07:58:00Z"
gh = requests.Session(); gh.headers["Authorization"] = "Bearer " + os.environ["GH_TOKEN"]
api = "https://api.github.com/repos/" + os.environ["REPO"]
while True:  # wait until every running "Calendar sync" started after the merge (the chain loads its code at start)
    runs = gh.get(f"{api}/actions/runs", params={"status": "in_progress", "per_page": 50}, timeout=30).json().get("workflow_runs", [])
    cal = [r for r in runs if r["name"] == "Calendar sync"]
    if cal and all(r["created_at"] > MERGED for r in cal): break
    print("waiting for the sync chain to restart:", [(r["id"], r["created_at"]) for r in cal]); time.sleep(300)
info = json.loads(os.environ["GCP_SA_KEY"]); P = info["project_id"]
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{P}"
f = pp.FS(s, P)
u = s.post(f"{idt}/accounts:lookup", json={"email": [OLD]}, timeout=30).json().get("users", [])
n = s.post(f"{idt}/accounts:lookup", json={"email": [NEW]}, timeout=30).json().get("users", [])
print("old login:", len(u), "gmail login exists:", len(n))
if len(u) != 1: sys.exit("old login not found")
uid = u[0]["localId"]; a = f.get(f"access/{uid}") or {}
print("access slug:", a.get("slug"), "disabled:", a.get("disabled"))
if a.get("slug") != SLUG: sys.exit("slug mismatch")
if n: sys.exit("gmail already has another login, stopping")
r = s.post(f"{idt}/accounts:update", json={"localId": uid, "email": NEW, "emailVerified": True}, timeout=30); print("auth update:", r.status_code); r.raise_for_status()
f.set(f"access/{uid}", {"email": NEW, "emailBy": "admin"}); print("access updated")
time.sleep(600)  # one sync round later: still on the gmail address?
print("after 10 min:", (f.get(f"access/{uid}") or {}).get("email"))
txt = """Hi DJ SABsonic,

You can now sign in to Mission Control with sabine.haiduk@gmail.com:

1. Open https://ibizastardustradio.com/resident/
2. Enter sabine.haiduk@gmail.com and tap "First time or forgot your password?"
3. Set your password with the link we email you, then sign in.

Your resident page is live. Show uploads and the time of your Instagram post now go through Mission Control only.

See you on air,
Ibiza Stardust Radio
"""
f.add("mail", {"to": NEW, "kind": "login-moved", "t": dt.datetime.now(dt.timezone.utc), "message": {"subject": "Your Mission Control login", "text": txt}})
for _ in range(24):
    time.sleep(10)
    st = [(m.get("delivery") or {}) for _, m in f.query("mail", "to", NEW) if m.get("kind") == "login-moved"]
    state = st[-1].get("state") if st else None; print("mail state:", state)
    if state in ("SUCCESS", "ERROR"): break
