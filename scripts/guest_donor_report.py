"""Read-only report: bookings on ISR's own guest calendar next to donations. Writes /tmp/report.json (encrypted in the workflow)."""
import datetime as dt, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import paypal_donations as pp
from sync_calendar import session

s, project = session()
fs = pp.FS(s, project)


def coll(name):
    out, tok = {}, None
    while True:
        r = s.get(f"{fs.base}/{name}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            out[d["name"].rsplit("/", 1)[1]] = {k: pp._val(v) for k, v in d.get("fields", {}).items()} | {"_created": d.get("createTime")}
        tok = j.get("nextPageToken")
        if not tok:
            return out


GF = ("name", "firstName", "lastName", "email", "status", "airDate", "airTime", "bookedBy", "bookedKind", "supporter", "supporterAt", "supporterBy",
      "supporterKind", "donation", "bookKey", "supporterKey", "instagram", "test", "calId", "_created")
rep = {"guestBook": coll("guestBook"),
       "slots": {k: v for k, v in coll("slots").items() if v.get("guestKey")},
       "guests": {k: {f: v[f] for f in GF if f in v} for k, v in coll("guests").items()},
       "donations": coll("donations"),
       "access": coll("access")}
now = dt.datetime.now(dt.timezone.utc)
rows, start = [], now - dt.timedelta(days=180)
while start < now:
    end = min(start + dt.timedelta(days=31), now)
    rows += pp.transactions(start, end); start = end
rep["paypal"] = []
for t in rows:
    ti, pi = t.get("transaction_info", {}), t.get("payer_info", {})
    amt = float(ti.get("transaction_amount", {}).get("value") or 0)
    n = pi.get("payer_name", {})
    rep["paypal"].append({"id": ti.get("transaction_id"), "at": ti.get("transaction_initiation_date"), "amt": amt, "cur": ti.get("transaction_amount", {}).get("currency_code"),
        "st": ti.get("transaction_status"), "code": ti.get("transaction_event_code"), "ref": ti.get("paypal_reference_id"), "custom": ti.get("custom_field"),
        "note": ti.get("transaction_note"), "subj": ti.get("transaction_subject"), "email": pi.get("email_address"),
        "name": n.get("alternate_full_name") or " ".join(x for x in (n.get("given_name"), n.get("surname")) if x)})
json.dump(rep, open("/tmp/report.json", "w"))
print({k: len(v) for k, v in rep.items()})
