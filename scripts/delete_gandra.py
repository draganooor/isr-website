"""One-off (Dragan 19.12.2026: "Gandra bin ich selbst ... überhaupt den ganzen Account" löschen): deletes the Mission
Control login "Gandra" completely: Firebase account, access/{uid}, communityMembers/{uid}, pages/gandra. Booked slots
are only listed. Only acts on logins with slug "gandra" that are no test login and have no Patreon membership (pid)."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS


def main():
    s, project = session()
    fs = FS(s, project)
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    hits = fs.query("access", "slug", "gandra")
    print(len(hits), "login(s) with slug gandra")
    for uid, a in hits:
        if a.get("test") or a.get("pid"):
            print("skip", uid[:6], "test" if a.get("test") else "has a Patreon membership"); continue
        booked = fs.query("slots", "uid", uid)
        if booked:
            print("still booked:", ", ".join(i for i, _ in booked))
        for path in [f"access/{uid}", f"communityMembers/{uid}", "pages/gandra"]:
            r = s.delete(f"{fs.base}/{path}", timeout=30); r.raise_for_status()
        r = s.post(f"{idt}/accounts:delete", json={"localId": uid}, timeout=30)
        print("deleted", uid[:6], "account" if r.ok else f"(account: {r.status_code})")


if __name__ == "__main__":
    main()
