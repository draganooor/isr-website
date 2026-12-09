"""One-off cleanup of ISR's PUBLIC Mixcloud channel (Dragan, 08.12.2026): old public shows of residents who no longer
pay are deleted. Shows of El Figo always stay. Run by hand (workflow "Mixcloud cleanup"):

- MODE=list (default): changes nothing. Lists every public show on the channel and sorts it into
  delete (resident found, not paying on Patreon, no booking in the calendar), keep (paying, booked, alwaysActive, El Figo)
  and unknown (no resident found, e.g. guest shows; never deleted). The list goes encrypted into the job log
  (scripts/cleanup-pub.pem, nothing personal in the public log) and the delete keys into Firestore private/mixcloudCleanup.
- MODE=delete: deletes exactly the shows of the last list that still count as "delete" now (checked again),
  waiting whenever Mixcloud says so. Can't be undone.

"Paying" is Patreon (private/paying, written by patreon_logins.py), not whether the resident page is shown: a hidden page
does not mean the resident stopped paying."""
import datetime as dt, json, os, re, sys, time, unicodedata
import requests
from sync_calendar import session, CAL

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MC_API = "https://api.mixcloud.com"
KEEP_ALWAYS = {"el-figo"}
MAX_SECONDS = 5 * 3600


def key(x):
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", x)


def nkey(x):
    k = key(x)
    return re.sub(r"^dj", "", k) or k


def fs_get(s, project, path):
    r = s.get(f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents/{path}", timeout=30)
    if r.status_code == 404:
        return {}
    r.raise_for_status()
    return {k: list(v.values())[0] for k, v in r.json().get("fields", {}).items()}


def fs_set(s, project, path, data):
    s.patch(f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents/{path}",
            json={"fields": {k: {"stringValue": str(v)} for k, v in data.items()}}, timeout=30).raise_for_status()


def classify(s, project, tok):
    res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
    paying = json.loads(fs_get(s, project, "private/paying").get("data") or "{}")
    if len(paying) < 100:
        sys.exit(f"private/paying has only {len(paying)} residents, stopping (Patreon list missing?)")
    # who is booked in the calendar (last 120 days and the next 6 months)
    now = dt.datetime.now(dt.timezone.utc)
    booked, token = set(), None
    while True:
        r = s.get(f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events", params={
            "timeMin": (now - dt.timedelta(days=120)).isoformat(), "timeMax": (now + dt.timedelta(days=183)).isoformat(),
            "singleEvents": "true", "maxResults": 2500, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status(); j = r.json()
        booked |= {key(e.get("summary")) for e in j.get("items", [])}
        token = j.get("nextPageToken")
        if not token:
            break
    # name keys of every resident (pages and logins), longest first so "dj alex mac" beats "alex"
    names = {}
    for r in res:
        for n in [r.get("name"), r.get("slug")]:
            k = nkey(n)
            if len(k) >= 2:  # short names count only as a whole part of the show name (see below)
                names.setdefault(k, set()).add(r["slug"])
    for slug, p in paying.items():
        for k in [nkey(p.get("n"))] + list(p.get("k") or []):
            if len(k) >= 2:
                names.setdefault(k, set()).add(slug)
    order = sorted(names, key=len, reverse=True)
    by_slug = {r["slug"]: r for r in res}
    page_name = lambda slug: (by_slug.get(slug) or {}).get("name") or (paying.get(slug) or {}).get("n") or slug

    def is_active(slug):
        r = by_slug.get(slug) or {}
        if slug in paying or r.get("alwaysActive") or slug in KEEP_ALWAYS:
            return True
        ks = [k for k in [nkey(r.get("name")), nkey(slug)] if len(k) >= 4]
        return any(k in b for b in booked for k in ks)

    out = {"delete": [], "keep": [], "unknown": []}
    url, params, pages = f"{MC_API}/{fs_get(s, project, 'config/mixcloud').get('user') or 'ibizastardustradio'}/cloudcasts/", {"limit": 100}, 0
    while url and pages < 200:
        r = requests.get(url, params=params, headers={"Authorization": "Bearer " + tok}, timeout=60)
        if r.status_code == 403 and "retry_after" in r.text:
            time.sleep(int(re.search(r"retry_after\D+(\d+)", r.text).group(1)) + 5); continue
        r.raise_for_status(); j = r.json(); params = None; pages += 1
        for c in j.get("data", []):
            # the DJ: a part of the name ("DJ - Title", "Title - DJ", "Title by DJ") that is a resident's name,
            # else a long resident name (7+ letters) somewhere in it
            parts = {nkey(p) for p in re.split(r"\s+[-|–—]\s+|\s+by\s+|\s*@\s*|\(|\)", c.get("name") or "") if p.strip()}
            n = key(c.get("name"))
            hit = next((k for k in order if k in parts), None) or next((k for k in order if len(k) >= 7 and k in n), None)
            slugs = names.get(hit) or set()
            row = {"key": c.get("key"), "name": c.get("name"), "date": (c.get("created_time") or "")[:10],
                   "url": c.get("url"), "plays": c.get("play_count")}
            if len(slugs) != 1:
                out["unknown"].append({**row, "dj": ", ".join(sorted(page_name(x) for x in slugs))})
                continue
            slug = next(iter(slugs)); row.update(slug=slug, dj=page_name(slug))
            out["keep" if is_active(slug) else "delete"].append(row)
        url = (j.get("paging") or {}).get("next")
    return out


def main():
    tok = os.environ.get("MIXCLOUD_TOKEN", "").strip()
    if not tok:
        sys.exit("MIXCLOUD_TOKEN missing")
    s, project = session()
    mode = os.environ.get("MODE", "list")
    out = classify(s, project, tok)
    print(f"public shows: delete {len(out['delete'])}, keep {len(out['keep'])}, unknown {len(out['unknown'])}")
    if mode == "list":
        fs_set(s, project, "private/mixcloudCleanup", {"data": json.dumps([x["key"] for x in out["delete"]]),
                                                       "t": dt.datetime.now(dt.timezone.utc).isoformat()})
        open("/tmp/report.json", "w").write(json.dumps(out, ensure_ascii=False, indent=1))
        return
    if mode != "delete":
        sys.exit("MODE must be list or delete")
    listed = set(json.loads(fs_get(s, project, "private/mixcloudCleanup").get("data") or "[]"))
    todo = [x for x in out["delete"] if x["key"] in listed]
    print(f"deleting {len(todo)} shows (listed {len(listed)}, still to delete now {len(out['delete'])})")
    t0, done, failed = time.time(), 0, 0
    for x in todo:
        while True:
            if time.time() - t0 > MAX_SECONDS:
                print(f"time is up: deleted {done}, failed {failed}, run the workflow again for the rest"); return
            r = requests.delete(f"{MC_API}/upload/{x['key'].strip('/')}/delete/", headers={"Authorization": "Bearer " + tok}, timeout=60)
            m = re.search(r"retry_after\D+(\d+)", r.text) if r.status_code == 403 else None
            if m:
                time.sleep(int(m.group(1)) + 5); continue
            break
        if r.ok or r.status_code == 404:
            done += 1; print(f"deleted {done}/{len(todo)}")
        else:
            failed += 1; print(f"failed ({r.status_code}): {' '.join(r.text.split())[:300].replace('{', '(').replace('}', ')')}")
    print(f"done: deleted {done}, failed {failed}")


if __name__ == "__main__":
    main()
