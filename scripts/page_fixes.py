"""Changes ISR makes to a resident's page on the DJ's own request (e.g. a new spelling of the DJ name), see page-fixes.json.

Runs once when page-fixes.json changes on main (.github/workflows/page-fixes.yml). Only the fields listed are written to
pages/{slug} (merge), everything else the resident published stays. The resident can change it again under "Your page" at
any time; nothing here runs on a schedule, so no sync puts the old value back.
A new "name" is also written to the DJ's login (access/{uid}.name) and community entry (communityMembers/{uid}.name):
"Your page" saves pages/{slug}.name from the login's name, and Mission Control greets and lists the DJ with it, so
without this the old name came back the next time the DJ saved their page (DJ Storm, 17.12.2026)."""
import json, os
from sync_calendar import session
from paypal_donations import FS

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    fixes = json.load(open(os.path.join(ROOT, "page-fixes.json"), encoding="utf-8"))
    s, project = session()
    fs = FS(s, project)
    for slug, fields in fixes.items():
        if slug.startswith("_"):
            continue
        cur = fs.get(f"pages/{slug}") or {}
        todo = {k: v for k, v in fields.items() if cur.get(k) != v}
        if not cur:
            print(f"{slug}: no page in Firestore yet, nothing to change")
        elif todo:
            fs.set(f"pages/{slug}", todo)
            print(f"{slug}: set {', '.join(todo)}")
        else:
            print(f"{slug}: already up to date")
        if "name" in fields:
            for coll in ("access", "communityMembers"):
                for doc_id, d in fs.query(coll, "slug", slug):
                    if d.get("name") != fields["name"]:
                        fs.set(f"{coll}/{doc_id}", {"name": fields["name"]})
                        print(f"{slug}: set name on {coll}/{doc_id[:6]}…")


if __name__ == "__main__":
    main()
