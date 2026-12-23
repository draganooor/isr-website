# TEMPORARY, never merge: read-only country statistics of "3. Guest Submissions" (hashes instead of names/emails).
import os, json, re, hashlib, unicodedata
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
c = service_account.Credentials.from_service_account_info(json.loads(os.environ["GCP_SA_KEY"]), scopes=["https://www.googleapis.com/auth/spreadsheets.readonly"])
s = AuthorizedSession(c); SID = "1SER3NP1XxMiv-U-8jNdrI9graD_1BOewIuEy2Y64Fw4"
h = lambda x: hashlib.sha256(x.encode()).hexdigest()[:16] if x else ""
def nk(x):
    x = re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", x or "").encode("ascii", "ignore").decode().lower())
    return re.sub(r"^dj", "", x) or x
out = []
for a in range(2, 6001, 1500):
    r = s.get(f"https://sheets.googleapis.com/v4/spreadsheets/{SID}", timeout=120, params={"ranges": f"'Form Responses 1'!A{a}:P{min(a+1499, 5978)}", "includeGridData": "true",
        "fields": "sheets.data(startRow,rowData.values(formattedValue,effectiveFormat.backgroundColor))"}); r.raise_for_status()
    for row in r.json()["sheets"][0]["data"][0].get("rowData", []):
        v = row.get("values", []); t = [(x.get("formattedValue") or "").strip() for x in v] + [""] * 16
        if not any(t): continue
        cols = {}
        for x in v[:12]:
            b = (x.get("effectiveFormat") or {}).get("backgroundColor") or {}
            k = "%.1f,%.1f,%.1f" % tuple(b.get(q, 0) for q in ("red", "green", "blue")); cols[k] = cols.get(k, 0) + 1
        out.append([t[0], h(t[1].lower()), h(t[8].lower()), h(nk(t[5])), t[11][:60], max(cols, key=cols.get) if cols else "", t[15]])
json.dump(out, open("/tmp/lookup.json", "w")); print(len(out), "rows")
