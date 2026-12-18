"""One-off (18.12.2026, Dragan chose 'Ein Zugang, neue Adresse'): five paying residents signed up again with another
address than Patreon's. Once the sync chain runs PR 356 (keeps a login email set by ISR), each existing login moves to
the new address (emailBy admin), the duplicate self sign-up is deleted, the request closed, and a short mail goes out."""
import datetime as dt, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
CASES = {  # new address -> (slug, old login address)
    "sabine.haiduk@gmx.de": ("dj-sabsonic", "4gp4y9zcgz@privaterelay.appleid.com", "DJ SABsonic"),
    "mrtaffudj@gmail.com": ("mr-taffu-dj", "u2479408139@gmail.com", "Mr TAFFU dj"),
    "simo96f@virgilio.it": ("mosca", "pgc66hkz8d@privaterelay.appleid.com", "MOSCA"),
    "info@worserec.com": ("dj-akoj", "don.stylez@gmail.com", "DJ Akoj"),
    "11mastasoul@gmail.com": ("masta-soul", "celimpilogumede7@gmail.com", "Masta Soul"),
}
MERGED = "2026-12-18T07:58:00Z"
gh = requests.Session(); gh.headers["Authorization"] = "Bearer " + os.environ["GH_TOKEN"]
api = "https://api.github.com/repos/" + os.environ["REPO"]
while True:
    runs = gh.get(f"{api}/actions/runs", params={"status": "in_progress", "per_page": 50}, timeout=30).json().get("workflow_runs", [])
    cal = [r for r in runs if r["name"] == "Calendar sync"]
    if cal and all(r["created_at"] > MERGED for r in cal): break
    print("waiting for the sync chain to restart:", [(r["id"], r["created_at"]) for r in cal]); time.sleep(300)
info = json.loads(os.environ["GCP_SA_KEY"]); P = info["project_id"]
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{P}"
f = pp.FS(s, P)
look = lambda e: s.post(f"{idt}/accounts:lookup", json={"email": [e]}, timeout=30).json().get("users", [])
done = []
for new, (slug, old, name) in CASES.items():
    o, n = look(old), look(new)
    if len(o) != 1: print(slug, ": old login not found, skipped"); continue
    ouid = o[0]["localId"]; a = f.get(f"access/{ouid}") or {}
    if a.get("slug") != slug: print(slug, ": slug mismatch", a.get("slug"), "skipped"); continue
    for u in n:  # the duplicate self sign-up (no login of its own besides the open request)
        nuid = u["localId"]
        if nuid == ouid: continue
        if (f.get(f"access/{nuid}") or {}).get("slug"): print(slug, ": new address already has a login, skipped"); break
        s.post(f"{idt}/accounts:delete", json={"localId": nuid}, timeout=30).raise_for_status()
        if f.get(f"requests/{nuid}"): f.set(f"requests/{nuid}", {"status": "merged", "doneAt": dt.datetime.now(dt.timezone.utc)})
        print(slug, ": duplicate sign-up removed")
    else:
        r = s.post(f"{idt}/accounts:update", json={"localId": ouid, "email": new, "emailVerified": True}, timeout=30); r.raise_for_status()
        f.set(f"access/{ouid}", {"email": new, "emailBy": "admin"}); print(slug, ": login moved"); done.append((new, name, ouid))
time.sleep(600)
for new, name, ouid in done:
    print(name, "after 10 min:", (f.get(f"access/{ouid}") or {}).get("email") == new)
    txt = f"""Hi {name},

You can now sign in to Mission Control with {new}:

1. Open https://ibizastardustradio.com/resident/
2. Enter {new} and tap "First time or forgot your password?"
3. Set your password with the link we email you, then sign in.

Show uploads and the time of your Instagram post now go through Mission Control only.

See you on air,
Ibiza Stardust Radio
"""
    f.add("mail", {"to": new, "kind": "login-moved", "t": dt.datetime.now(dt.timezone.utc), "message": {"subject": "Your Mission Control login", "text": txt}})
time.sleep(120)
for new, name, _ in done:
    st = [(m.get("delivery") or {}).get("state") for _, m in f.query("mail", "to", new) if m.get("kind") == "login-moved"]
    print(name, "mail:", st)
