"""One-off (13.12.2026, The Arkitekt asked himself): show his artist name instead of his civil name. Changes access/{uid}.name and the
Auth displayName; the slug only if nothing hangs on the old one. Email untouched, no mail. Prints no addresses."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
UID, OLD, NEW, NAME = "P8gU3AVmzIgsuVoBBElVxCfnsh43", "amar-bhatt", "the-arkitekt", "The Arkitekt"
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/identitytoolkit"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
idt = f"https://identitytoolkit.googleapis.com/v1/projects/{info['project_id']}"
f = pp.FS(s, info["project_id"])
acc = f.get(f"access/{UID}") or {}
print("access slug:", acc.get("slug"), "name:", acc.get("name"), "isNew:", acc.get("isNew"))
if acc.get("slug") != OLD: print("unexpected slug, stopping"); sys.exit(1)
hang = {}
for c in ("slots", "shows", "tracks", "publish", "promo", "requests"):
    hang[c] = len(f.query(c, "uid", UID)) + len(f.query(c, "slug", OLD))
for p in (f"pages/{OLD}", f"pages/{NEW}"):
    hang[p] = f.get(p) is not None
hang["new_slug_in_access"] = len(f.query("access", "slug", NEW))
for d in ("public/patreon", "private/paying", "config/busy"):
    doc = s.get(f"{f.base}/{d}").text
    hang[d] = (OLD in doc)
res = json.load(open(os.path.join(os.path.dirname(os.path.dirname(__file__)), "residents.json"), encoding="utf-8"))
hang["residents.json"] = any(r["slug"] in (OLD, NEW) for r in res)
print("references:", hang)
change_slug = not any(v for v in hang.values())
upd = {"name": NAME, **({"slug": NEW} if change_slug else {})}
f.set(f"access/{UID}", upd)
r = s.post(f"{idt}/accounts:update", json={"localId": UID, "displayName": NAME}); print("auth displayName:", r.status_code)
a = f.get(f"access/{UID}"); u = s.post(f"{idt}/accounts:lookup", json={"localId": [UID]}).json()["users"][0]
print("now: slug", a.get("slug"), "| name", a.get("name"), "| displayName", u.get("displayName"), "| email unchanged:", a.get("email") == acc.get("email"), "| slug changed:", change_slug)
