"""Resident pages of DJs who signed in to Mission Control (Dragan 19.12.2026): until most residents have signed in, the
website shows only their pages, whatever the photo; the others stay hidden until they sign in. Writes the page slugs of
everyone with at least one "login" entry in activity/ (same rule as the admin box, admin/signups.js) to public/signedin
{data: JSON list of slugs}, read by index.html. Page slugs are public anyway; nothing personal is written or logged."""
import datetime as dt, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS


def main():
    s, project = session()
    fs = FS(s, project)
    uids = {a.get("uid") for _, a in fs.query("activity", "kind", "login") if a.get("uid")}
    acc, token = {}, None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            acc[d["name"].rsplit("/", 1)[1]] = {k: v.get("stringValue") for k, v in d.get("fields", {}).items()}
        token = j.get("nextPageToken")
        if not token:
            break
    slugs = sorted({a["slug"] for u, a in acc.items() if u in uids and a.get("slug") and a.get("role", "resident") != "guest"})
    data = json.dumps(slugs)
    if (fs.get("public/signedin") or {}).get("data") != data:
        fs.set("public/signedin", {"data": data, "t": dt.datetime.now(dt.timezone.utc)}, merge=False)
    print(len(slugs), "resident pages with a Mission Control sign-in")


if __name__ == "__main__":
    main()
