"""One-off: personal booking exception chosen by Dragan (15.12.2026): NYC OG DJ BONDS may book 4 weekend slots a month."""
from sync_calendar import session, val
s, project = session()
fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
hits, tok = [], None
while True:
    r = s.get(f"{fs}/access", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
    hits += [d for d in j.get("documents", []) if "BONDS" in (val(d["fields"].get("name", {})) or "").upper()]
    tok = j.get("nextPageToken")
    if not tok: break
assert len(hits) == 1, [val(d["fields"].get("name", {})) for d in hits]
d = hits[0]
s.patch("https://firestore.googleapis.com/v1/" + d["name"], params={"updateMask.fieldPaths": ["profile", "profileBy"]},
        json={"fields": {"profile": {"stringValue": "resident-4weekend"}, "profileBy": {"stringValue": "admin"}}}, timeout=30).raise_for_status()
print("set", val(d["fields"]["name"]), "-> resident-4weekend (admin)")
