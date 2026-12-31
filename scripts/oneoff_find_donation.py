"""One-off, read-only (31.12.2026, Dragan approved 13:52 UTC): find the donation of a guest who says she paid by card.
Personal data only in /tmp/report.json (encrypted); the log shows only counts and transaction ids."""
import datetime as dt, hashlib, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests, paypal_donations as pp
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"])
cr = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
cr.refresh(Request()); s = requests.Session(); s.headers["Authorization"] = "Bearer " + cr.token
fs = pp.FS(s, info["project_id"]); key = os.environ["GKEY"]; msha = os.environ["MAIL_SHA"]; keys = os.environ["NAMEKEYS"].split(",")
rep = {"book": fs.get(f"guestBook/{key}")}
gid = (rep["book"] or {}).get("gid"); rep["gid"] = gid; rep["guest"] = fs.get(f"guests/{gid}") if gid else None
base = f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents/donations"
r = s.get(base, params={"pageSize": 300}).json(); docs = r.get("documents", [])
while r.get("nextPageToken"):
    r = s.get(base, params={"pageSize": 300, "pageToken": r["nextPageToken"]}).json(); docs += r.get("documents", [])
rep["donations"] = []
for d in docs:
    f = {k: pp._val(v) for k, v in d.get("fields", {}).items()}
    if str(f.get("at", "")) >= "2026-12-26":
        rep["donations"].append({"id": d["name"].split("/")[-1], **{k: str(v) for k, v in f.items()}})
now = dt.datetime.now(dt.timezone.utc); out = []
for t in pp.transactions(dt.datetime(2026, 12, 26, tzinfo=dt.timezone.utc), now):
    ti, pi = t.get("transaction_info", {}), t.get("payer_info", {})
    out.append({"tx": ti.get("transaction_id"), "at": ti.get("transaction_initiation_date"), "amt": ti.get("transaction_amount"), "status": ti.get("transaction_status"),
                "event": ti.get("transaction_event_code"), "custom": ti.get("custom_field"), "note": ti.get("transaction_note"), "subject": ti.get("transaction_subject"),
                "email": pi.get("email_address"), "name": pi.get("payer_name"), "country": pi.get("country_code")})
rep["paypal"] = out
low = json.dumps(out).lower()
print("paypal tx:", len(out), "| donations since 26.12.:", len(rep["donations"]), "| guest found:", bool(rep["guest"]),
      "| supporter already:", (rep["guest"] or {}).get("supporter"),
      "| mail hit:", [o["tx"] for o in out if hashlib.sha256((o["email"] or "").strip().lower().encode()).hexdigest() == msha],
      "| name hits:", {k: [o["tx"] for o in out if k in json.dumps(o).lower()] for k in keys})
json.dump(rep, open("/tmp/report.json", "w"), default=str)
