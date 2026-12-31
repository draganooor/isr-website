"""The one permanent test login of Mission Control (Dragan 18.12.2026: the old ones are deleted, one stays for good).

- Makes the test login if it is missing: TEST_EMAIL, access/{uid} with test: true, name "Gandra" (Dragan 29.12.2026,
  before "ISR Test"), slug "isr-test" (stays, it keeps the login off the site). A changed NAME is carried into everything
  that shows it (rename).
  The same login is a resident or a guest: the admin page (Residents tab, card "Test-Login") switches access.role.
  For the guest view it has its own guest entry guests/isr-test (test: true, never in the guest list) and an open guest
  booking key guestBook/{key}. A new password is made only when the account is created (or by hand with
  "new password"); it is printed encrypted with
  scripts/cleanup-pub.pem (only ISR reads it). Afterwards change it with "Forgot password" or keep it.
Safe to run again: nothing is created twice, nothing real is touched."""
import json, os, secrets, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS

TEST_EMAIL = "test@ibizastardustradio.com"
NAME, SLUG, GID = "Gandra", "isr-test", "isr-test"


def rename(s, fs, uid, key):
    """NAME in every place that keeps its own copy: guest entry, booking key, gift / Fast-Track link, page, chats, bookings."""
    n = 0
    def put(path, data):
        nonlocal n
        fs.set(path, data); n += 1
    for path in (f"guests/{GID}", f"guestBook/{key}", f"pages/{SLUG}", f"communityMembers/{uid}", f"residentPhone/{uid}"):
        if (fs.get(path) or {}).get("name") not in (None, NAME):
            put(path, {"name": NAME})
    for coll in ("refCodes", "slots", "board"):
        for i, x in fs.query(coll, "uid", uid):
            if x.get("name") != NAME:
                put(f"{coll}/{i}", {"name": NAME})
    for coll in ("dms", "board"):  # n = {uid: name} of the people in the conversation
        q = {"structuredQuery": {"from": [{"collectionId": coll}], "where": {"fieldFilter": {
            "field": {"fieldPath": "m"}, "op": "ARRAY_CONTAINS", "value": {"stringValue": uid}}}}}
        r = s.post(fs.base + ":runQuery", json=q, timeout=30); r.raise_for_status()
        for d in (x["document"] for x in r.json() if x.get("document")):
            path = f"{coll}/{d['name'].rsplit('/', 1)[1]}"
            if ((fs.get(path) or {}).get("n") or {}).get(uid) != NAME:
                # only this one entry of the map: someone may join the conversation at the same moment
                s.patch(f"{fs.base}/{path}", params=[("updateMask.fieldPaths", f"n.`{uid}`"), ("currentDocument.exists", "true")],
                        json={"fields": {"n": {"mapValue": {"fields": {uid: {"stringValue": NAME}}}}}}, timeout=30).raise_for_status(); n += 1
    for ch in ("general", "collabs", "test"):
        q = {"structuredQuery": {"from": [{"collectionId": "msgs"}], "where": {"fieldFilter": {
            "field": {"fieldPath": "uid"}, "op": "EQUAL", "value": {"stringValue": uid}}}}}
        r = s.post(f"{fs.base}/community/{ch}:runQuery", json=q, timeout=30); r.raise_for_status()
        for d in (x["document"] for x in r.json() if x.get("document")):
            if d.get("fields", {}).get("name", {}).get("stringValue") != NAME:
                put(f"community/{ch}/msgs/{d['name'].rsplit('/', 1)[1]}", {"name": NAME})
    print("renamed to", NAME, "in", n, "places")


def main():
    s, project = session()
    fs = FS(s, project)
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    u = s.post(f"{idt}/accounts:lookup", json={"email": [TEST_EMAIL]}, timeout=30); u.raise_for_status()
    users = u.json().get("users") or []
    pw = None
    if users:
        uid = users[0]["localId"]
        if os.environ.get("NEW_PASSWORD") == "true":  # run by hand with "new password": the old one is forgotten
            pw = secrets.token_urlsafe(9).replace("-", "x").replace("_", "y") + "7!"
            s.post(f"{idt}/accounts:update", json={"localId": uid, "password": pw}, timeout=30).raise_for_status()
            print("new password set")
    else:
        pw = secrets.token_urlsafe(9).replace("-", "x").replace("_", "y") + "7!"
        c = s.post(f"{idt}/accounts", json={"email": TEST_EMAIL, "password": pw, "emailVerified": True, "displayName": NAME}, timeout=30)
        c.raise_for_status(); uid = c.json()["localId"]
        print("test login created")
    g = fs.get(f"guests/{GID}") or {}
    key = g.get("bookKey") or secrets.token_hex(16)
    if not fs.get(f"guestBook/{key}"):
        fs.set(f"guestBook/{key}", {"gid": GID, "name": NAME, "title": "Test", "email": TEST_EMAIL, "kind": "guest", "status": "open", "test": True})
    if not g:
        fs.set(f"guests/{GID}", {"test": True, "name": NAME, "email": TEST_EMAIL, "bookKey": key, "status": "done", "uid": uid})
    a = fs.get(f"access/{uid}") or {}
    fs.set(f"access/{uid}", {"test": True, "name": NAME, "slug": SLUG, "email": TEST_EMAIL, "gid": GID, "bookKey": key,
                             "kind": "guest", "role": a.get("role") or "resident", "disabled": False})
    s.post(f"{idt}/accounts:update", json={"localId": uid, "displayName": NAME}, timeout=30).raise_for_status()
    rename(s, fs, uid, key)
    print("test login ready, mode:", a.get("role") or "resident")
    if pw:
        open("/tmp/lookup.json", "w").write(json.dumps({"email": TEST_EMAIL, "password": pw}))


if __name__ == "__main__":
    main()
