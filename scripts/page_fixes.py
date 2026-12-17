"""Changes ISR makes to a resident's page on the DJ's own request (e.g. a new spelling of the DJ name), see page-fixes.json.

Runs once when page-fixes.json changes on main (.github/workflows/page-fixes.yml). Only the fields listed are written to
pages/{slug} (merge), everything else the resident published stays. The resident can change it again under "Your page" at
any time; nothing here runs on a schedule, so no sync puts the old value back."""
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


if __name__ == "__main__":
    main()
