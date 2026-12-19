"""One-off count (aggregates only, public log): Mission Control logins vs. who really signed in."""
import datetime as dt, collections
from sync_calendar import session
from paypal_donations import FS


def main():
    s, project = session(); fs = FS(s, project)
    acc, tok = {}, None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30); r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            f = {k: next(iter(v.values()), None) for k, v in d.get("fields", {}).items()}
            acc[d["name"].rsplit("/", 1)[1]] = f
        tok = j.get("nextPageToken")
        if not tok: break
    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    users, tok = {}, None
    while True:
        r = s.get(f"{idt}/accounts:batchGet", params={"maxResults": 1000, **({"nextPageToken": tok} if tok else {})}, timeout=60); r.raise_for_status(); j = r.json()
        for u in j.get("users", []): users[u["localId"]] = u
        tok = j.get("nextPageToken")
        if not tok or not j.get("users"): break
    q = {"structuredQuery": {"from": [{"collectionId": "activity"}], "where": {"fieldFilter": {"field": {"fieldPath": "kind"}, "op": "IN",
         "value": {"arrayValue": {"values": [{"stringValue": "login"}, {"stringValue": "open"}]}}}}}}
    r = s.post(fs.base + ":runQuery", json=q, timeout=60); r.raise_for_status()
    seen = collections.defaultdict(list)
    for x in r.json():
        d = x.get("document")
        if not d: continue
        f = d["fields"]; uid = f.get("uid", {}).get("stringValue")
        t = f.get("t", {}).get("timestampValue")
        if uid and t: seen[uid].append(t[:19])
    launch = "2026-12-17T19:00:00"  # 20:00 Ibiza time
    c = collections.Counter()
    for uid, a in acc.items():
        if a.get("test") is True or a.get("slug") == "isr-test": c["test"] += 1; continue
        role = "gast" if a.get("role") == "guest" else "resident"
        lock = "gesperrt" if a.get("disabled") is True else "offen"
        u = users.get(uid, {})
        cr, ll, pw = int(u.get("createdAt", 0)), int(u.get("lastLoginAt", 0)), u.get("passwordUpdatedAt") or 0
        auth_in = ll - cr > 120000
        act = bool(seen.get(uid))
        c[f"{role}|{lock}|alle"] += 1
        c[f"{role}|{lock}|via={a.get('via') or '-'}"] += 1
        if act: c[f"{role}|{lock}|eingeloggt(protokoll)"] += 1
        if auth_in: c[f"{role}|{lock}|eingeloggt(auth)"] += 1
        if act or auth_in: c[f"{role}|{lock}|eingeloggt(eins von beiden)"] += 1
        if act and min(seen[uid]) >= launch: c[f"{role}|{lock}|erstmals seit launch(protokoll)"] += 1
        if ll and dt.datetime.fromtimestamp(ll/1000, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S") >= launch and auth_in: c[f"{role}|{lock}|letzter login seit launch(auth)"] += 1
        if not u: c[f"{role}|{lock}|kein auth-konto"] += 1
    print("SIGNUPS", dict(sorted(c.items())), "activity-uids", len(seen), "auth-users", len(users))


if __name__ == "__main__":
    main()
