"""One-time before the launch: a resident login for every paying Patreon member, so DJs only need to set a password.

For each active patron with a resident page (patreon-map.json or the same name match as sync_patreon.py) a Firebase login
is created with the Patreon email and a random password nobody knows, linked to the page (access/{uid}). The DJ then
types that email on /resident, taps "First time or forgot your password" and gets the link from ISR's address
(password_links.py). No email is sent by this script.

Skipped: pages that already have a login, emails that already have a Firebase account, patrons without a resident page.
MODE=dry (default) creates nothing and only counts; MODE=create creates the logins.
Names and emails only go into the encrypted report (scripts/report-pub.pem), the log shows counts."""
import datetime as dt, json, os, secrets, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sync_calendar import session
from paypal_donations import FS
from sync_patreon import members, nkey

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    mode = os.environ.get("MODE", "dry")
    s, project = session()
    fs = FS(s, project)
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    active = [m for m in members(os.environ["PATREON_TOKEN"]) if m["status"] == "active_patron"]
    res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
    manual = {mid: slug for slug, mid in json.load(open(os.path.join(ROOT, "patreon-map.json"))).items()}
    by_key = {}
    for r in res:
        for k in (nkey(r["name"]), nkey(r["slug"])):
            by_key.setdefault(k, r)
    by_slug = {r["slug"]: r for r in res}
    linked, token = set(), None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        linked |= {d.get("fields", {}).get("slug", {}).get("stringValue") for d in j.get("documents", [])}
        token = j.get("nextPageToken")
        if not token:
            break
    rep = {"create": [], "has_login": [], "email_taken": [], "no_page": [], "no_email": []}
    seen = set()
    for m in active:
        r = by_slug.get(manual.get(m["id"])) or next((by_key[nkey(n)] for n in m["names"] if len(nkey(n)) >= 3 and nkey(n) in by_key), None)
        row = {"patron": [n for n in m["names"] if n], "email": m["email"], "page": r and r["slug"], "dj": r and r["name"]}
        if not r: rep["no_page"].append(row); continue
        if not m["email"]: rep["no_email"].append(row); continue
        if r["slug"] in linked or r["slug"] in seen: rep["has_login"].append(row); continue
        u = s.post(f"{idt}/accounts:lookup", json={"email": [m["email"]]}, timeout=30); u.raise_for_status()
        if u.json().get("users"): rep["email_taken"].append(row); continue
        seen.add(r["slug"]); rep["create"].append(row)
    print(f"active patrons: {len(active)} | logins to create: {len(rep['create'])} | page already has a login: {len(rep['has_login'])} | "
          f"email already has an account: {len(rep['email_taken'])} | no resident page: {len(rep['no_page'])} | no email: {len(rep['no_email'])}")
    if mode == "create":
        now, n = dt.datetime.now(dt.timezone.utc), 0
        for row in rep["create"]:
            c = s.post(f"{idt}/accounts", json={"email": row["email"], "password": secrets.token_urlsafe(24) + "Aa1!",
                                                "emailVerified": True, "displayName": row["dj"]}, timeout=30)
            c.raise_for_status()
            fs.set(f"access/{c.json()['localId']}", {"slug": row["page"], "name": row["dj"], "email": row["email"], "isNew": False,
                                                     "disabled": False, "via": "prelaunch", "t": now}, merge=False)
            n += 1
        print(f"logins created: {n}")
    json.dump(rep, open("/tmp/report.json", "w"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
