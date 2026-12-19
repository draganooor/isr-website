"""Logins from before the activity log (Dragan 17.12.2026): Firebase Auth keeps, per login, when it was created and when
it last signed in with a password. This writes both into activity/ (admin tab "Protokoll"), once per login and time
(the document id holds the time, so running it again adds nothing twice).

Only times up to the moment the log went live count (adminconfig/activity.since, set on the first run): from then on
Mission Control writes every login itself (portal/activity.js), so the same login would otherwise appear twice."""
import datetime as dt
from sync_calendar import session
from paypal_donations import FS
from activity_log import log


def main():
    s, project = session()
    fs = FS(s, project)
    cfg = fs.get("adminconfig/activity") or {}
    since = cfg.get("since")
    if not since:
        since = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        fs.set("adminconfig/activity", {"since": since})
    cutoff = dt.datetime.strptime(since[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=dt.timezone.utc)

    acc, token = {}, None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: v.get("stringValue") for k, v in d.get("fields", {}).items()}
            acc[d["name"].rsplit("/", 1)[1]] = f
        token = j.get("nextPageToken")
        if not token:
            break

    idt = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
    users, token = [], None
    while True:
        r = s.get(f"{idt}/accounts:batchGet", params={"maxResults": 1000, **({"nextPageToken": token} if token else {})}, timeout=60)
        r.raise_for_status(); j = r.json()
        users += j.get("users", [])
        token = j.get("nextPageToken")
        if not token or not j.get("users"):
            break

    n = 0
    when = lambda ms: dt.datetime.fromtimestamp(int(ms) / 1000, dt.timezone.utc)
    for u in users:
        a = acc.get(u["localId"])
        if not a:  # anonymous visitors of the website, admins, logins without a resident page
            continue
        role = "guest" if a.get("role") == "guest" else "resident"
        who = dict(uid=u["localId"], slug=a.get("slug") or "", name=a.get("name") or "", role=role, ref=f"access/{u['localId']}")
        if u.get("lastLoginAt") and when(u["lastLoginAt"]) <= cutoff:
            log(fs, "login", "Angemeldet mit E-Mail und Passwort (letzte Anmeldung vor dem Protokoll, aus Firebase)",
                t=when(u["lastLoginAt"]), doc_id=f"auth-login-{u['localId']}-{u['lastLoginAt']}", **who)
            n += 1
        if u.get("createdAt") and when(u["createdAt"]) <= cutoff:
            pat = a.get("via") == "patreon"  # made by the server for a paying patron, same kind as patreon_logins.py writes
            log(fs, "account" if pat else "signup", "Login angelegt (zahlt auf Patreon)" if pat else "Login erstellt" + (" (Gast)" if role == "guest" else ""),
                t=when(u["createdAt"]), doc_id=f"auth-new-{u['localId']}", **who)
            n += 1
    print(f"activity from Firebase Auth: {n} entries for {len(users)} logins, up to {since}")


if __name__ == "__main__":
    main()


if __name__ == "__main__":
    import mc_signups; mc_signups.main()
