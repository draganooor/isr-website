"""One-off: CSV of every paying Patreon resident (email, first name, tier) for the Mission Control launch mail."""
import os, json, csv, io
from sync_patreon import members, paying
ms = members(os.environ["PATREON_TOKEN"].strip())
rows, seen = [], set()
for m in ms:
    e = (m.get("email") or "").strip().lower()
    if not e or e in seen or not paying(m):
        continue
    seen.add(e)
    full = (m.get("names") or [""])[0] or ""
    rows.append({"email": e, "name": full.split(" ")[0] if full else "", "full_name": full, "tier": m.get("tier") or ""})
print("PAYING_WITH_EMAIL", len(rows), "ALL_PAYING", sum(1 for m in ms if paying(m)))
buf = io.StringIO(); w = csv.DictWriter(buf, fieldnames=["email", "name", "full_name", "tier"]); w.writeheader(); w.writerows(rows)
open("/tmp/report.json", "w").write(buf.getvalue())
