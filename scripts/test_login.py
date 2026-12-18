"""The one permanent test login of Mission Control (Dragan 18.12.2026: delete the old test logins, keep one for good).

- Deletes the old test logins once: "Test DJ" (donate@), "DJ Payment" (payments@), "Dado" (+test2) and an empty account
  without access: their Firebase account, access/{uid}, communityMembers/{uid} and pages/{slug}. Their bookings
  (slots/) are only listed, never deleted here.
- Makes the test login if it is missing: TEST_EMAIL, access/{uid} with test: true, name "ISR Test", slug "isr-test".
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
NAME, SLUG, GID = "ISR Test", "isr-test", "isr-test"
OLD = {  # uid -> slug of the old test logins (found 18.12.2026, Dragan confirmed)
    "oNKzRsz0yYTbdfwlnJGHc3UtcK72": "test-dj",
    "wYCrCgIIMkSLjz5XXO3F7AX9uUk2": "dj-payment",
    "M5DYRpCnLuWMo8SQoQQzF6Cjkvh2": "dado",
    "6FsItznYtOgehD0gckVKNaFMuSG3": "",  # empty account, never had access
}


def main():
    s, project = session()
    fs = FS(s, project)
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    for uid, slug in OLD.items():
        a = fs.get(f"access/{uid}")
        if a and not a.get("test") and a.get("slug") != slug:
            print("skip", uid[:6], "(not the old test login any more)"); continue
        booked = fs.query("slots", "uid", uid)
        if booked:
            print("old test login", slug or uid[:6], "still has", len(booked), "booked hours:", ", ".join(i for i, _ in booked))
        for path in [f"access/{uid}", f"communityMembers/{uid}"] + ([f"pages/{slug}"] if slug else []):
            r = s.delete(f"{fs.base}/{path}", timeout=30); r.raise_for_status()
        r = s.post(f"{idt}/accounts:delete", json={"localId": uid}, timeout=30)
        print("deleted", slug or uid[:6], "account" if r.ok else f"(account: {r.status_code})")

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
    print("test login ready, mode:", a.get("role") or "resident")
    if pw:
        open("/tmp/lookup.json", "w").write(json.dumps({"email": TEST_EMAIL, "password": pw}))


if __name__ == "__main__":
    main()
