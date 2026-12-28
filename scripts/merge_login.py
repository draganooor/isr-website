"""One DJ, two logins (Dragan 18.12.2026: one login per DJ). A former resident came back under a new Patreon account with
another email: Patreon made a new member, patreon_logins.py a new, empty login, and the old one (shows, page, history)
stayed locked. This moves the old login onto the new membership and email and removes the empty one.

OLD_PID, NEW_PID: Patreon member ids of the old and the new membership. MODE=dry only counts what refers to each login;
MODE=apply moves everything that refers to the new login over to the old one, then switches the old login to the new
email and member, unlocks it as a returning resident and deletes the new one. Only counts and collection names are
printed (the repository is public)."""
import datetime as dt, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from sync_calendar import session
from paypal_donations import FS, _val, _enc
from activity_log import log as act

SKIP = {"mail", "mailweb", "activity", "access", "listenerLive", "listenerReports", "follows", "appDevices"}
PARENTS = {"community", "dms", "board", "likes"}  # the only documents with subcollections that hold per-DJ data  # sent mails and the log stay as they are; access is handled below


def docs(s, base, parent=""):
    """Every document (path, fields) of the database, subcollections included."""
    r = s.post(f"{base}{parent}:listCollectionIds", json={"pageSize": 300}, timeout=30); r.raise_for_status()
    for c in r.json().get("collectionIds", []):
        if c in SKIP:
            continue
        tok = None
        while True:
            r = s.get(f"{base}{parent}/{c}", params={"pageSize": 300, "showMissing": "true", **({"pageToken": tok} if tok else {})}, timeout=60)
            r.raise_for_status(); j = r.json()
            for d in j.get("documents", []):
                path = d["name"].split("/documents/", 1)[1]
                yield path, d.get("fields", {})
                if c in PARENTS:
                    yield from docs(s, base, "/" + path)
            tok = j.get("nextPageToken")
            if not tok:
                break


def main():
    mode, old_pid, new_pid = os.environ.get("MODE", "dry"), os.environ["OLD_PID"].strip(), os.environ["NEW_PID"].strip()
    s, project = session(); fs = FS(s, project)
    base = fs.base.rsplit("/documents", 1)[0] + "/documents"
    acc = {u: a for u, a in ((d["document"]["name"].rsplit("/", 1)[1], {k: _val(v) for k, v in d["document"].get("fields", {}).items()})
                             for d in s.post(fs.base + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "access"}], "where": {
                                 "fieldFilter": {"field": {"fieldPath": "pid"}, "op": "IN", "value": {"arrayValue": {"values": [
                                     {"stringValue": old_pid}, {"stringValue": new_pid}]}}}}}}, timeout=30).json() if d.get("document"))}
    old = [(u, a) for u, a in acc.items() if a.get("pid") == old_pid]
    new = [(u, a) for u, a in acc.items() if a.get("pid") == new_pid]
    print("logins: old", len(old), "new", len(new))
    if len(old) != 1 or len(new) != 1:
        sys.exit("need exactly one login each")
    (ou, oa), (nu, na) = old[0], new[0]
    print("old:", {k: oa.get(k) for k in ("role", "disabled", "disabledBy", "previewInvitedAt", "previewStart")}, "has slug", bool(oa.get("slug")))
    print("new:", {k: na.get(k) for k in ("role", "disabled", "disabledBy", "isNew", "via")}, "has slug", bool(na.get("slug")))
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    for name, u in (("old", ou), ("new", nu)):
        r = s.post(f"{idt}/accounts:lookup", json={"localId": [u]}, timeout=30); r.raise_for_status()
        x = (r.json().get("users") or [{}])[0]
        print(name, "auth: created", dt.datetime.fromtimestamp(int(x.get("createdAt", 0)) / 1000, dt.timezone.utc).isoformat()[:16],
              "last login", dt.datetime.fromtimestamp(int(x.get("lastLoginAt", 0)) / 1000, dt.timezone.utc).isoformat()[:16] if x.get("lastLoginAt") else None,
              "password set by DJ", bool(x.get("passwordUpdatedAt")) and x.get("passwordUpdatedAt") != x.get("createdAt"))
    keys = {"uid": nu, "slug": na.get("slug") or "\0", "email": (na.get("email") or "\0").lower()}
    hits = {}
    for path, f in docs(s, base):
        coll = path.rsplit("/", 2)[-2] if path.count("/") >= 1 else path
        if path.split("/")[0] in SKIP:
            continue
        raw = json.dumps(f).lower()
        idhit = nu in path
        what = [k for k, v in keys.items() if v.lower() in raw]
        if idhit or what:
            hits.setdefault(coll, []).append((path, idhit, what))
    for c, h in sorted(hits.items()):
        print("refers to new login:", c, len(h), sorted({w for _, i, ws in h for w in ws + (["doc id"] if i else [])}),
              [p.replace(nu, "<new uid>") for p, _, _ in h])
    if mode != "apply":
        print("dry run, nothing changed"); return
    # derived lists the sync jobs rebuild every few minutes from the logins (resident list, visibility, archive matches)
    derived = {"adminconfig", "archiveDrive", "public", "private", "bookrules"}
    def swap(v):
        if isinstance(v, str): return v.replace(nu, ou)
        if isinstance(v, dict): return {k: swap(x) for k, x in v.items()}
        if isinstance(v, list): return [swap(x) for x in v]
        return v
    for c, h in hits.items():
        for path, idhit, _ in h:
            last = path.rsplit("/", 1)[-1]
            if c in derived:
                if path == "private/spinIssued":  # this month's spin ticket moves with the login (below)
                    r = s.get(f"{base}/{path}", timeout=30); r.raise_for_status()
                    s.patch(f"{base}/{path}", json={"fields": swap(r.json().get("fields", {}))}, timeout=30).raise_for_status()
                elif c == "bookrules":
                    s.delete(f"{base}/{path}", timeout=30).raise_for_status()  # booking_rules.py writes it for the old uid
                continue
            if last == nu or last.startswith(nu + "_"):  # per-login docs (spins, bookcount, communityMembers, ...)
                tgt = path.rsplit("/", 1)[0] + "/" + last.replace(nu, ou)
                r = s.get(f"{base}/{path}", timeout=30); r.raise_for_status()
                if fs.get(tgt) is None:
                    s.patch(f"{base}/{tgt}", json={"fields": swap(r.json().get("fields", {}))}, timeout=30).raise_for_status()
                s.delete(f"{base}/{path}", timeout=30).raise_for_status()
                print("moved", c)
            else:  # a document that mentions the new login: point it at the old one
                r = s.get(f"{base}/{path}", timeout=30); r.raise_for_status()
                s.patch(f"{base}/{path}", json={"fields": swap(r.json().get("fields", {}))}, timeout=30).raise_for_status()
                print("repointed", c)
    mail = na["email"].strip().lower()
    d = s.post(f"{idt}/accounts:delete", json={"localId": nu}, timeout=30)
    if not d.ok and "USER_NOT_FOUND" not in d.text:
        d.raise_for_status()
    s.post(f"{idt}/accounts:update", json={"localId": ou, "email": mail, "emailVerified": True, "disableUser": False}, timeout=30).raise_for_status()
    now = dt.datetime.now(dt.timezone.utc)
    back = {"role": "resident", "previewBackAt": now} if oa.get("role") == "preview" else {}
    # the new login carries the DJ name and slug from Patreon (the old one was made from the email); the archive uses that slug
    named = {k: na[k] for k in ("name", "slug") if na.get(k)}
    fs.set(f"access/{ou}", {"email": mail, "emailBy": "admin", "pid": new_pid, "disabled": False, "disabledBy": "", **named, **back})
    s.delete(f"{base}/access/{nu}", timeout=30).raise_for_status()
    act(fs, "account", "Rückkehrer mit neuem Patreon-Konto: alter Login auf neue E-Mail und Mitgliedschaft umgestellt, leerer neuer Login entfernt",
        uid=ou, slug=oa.get("slug"), name=oa.get("name"), ref=f"access/{ou}")
    print("done: old login on the new email and membership, unlocked; new login removed")


if __name__ == "__main__":
    main()
