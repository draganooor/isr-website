"""One-off report (thread "Fill missing Instagram on resident list"): which residents on the Mission Control
resident list have no Instagram handle, and what the calendar holds for them. Read-only."""
import datetime as dt, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import requests
from build_dj_calendars import session, ig_handle, ROOT, CAL, TZ
from notify_followers import matcher, val, nkey

s, project = session()
fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"

def coll(name):
    out, tok = [], None
    while True:
        r = s.get(f"{fs}/{name}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        out += [(d["name"].rsplit("/", 1)[1], {k: val(v) for k, v in d.get("fields", {}).items()}) for d in j.get("documents", [])]
        tok = j.get("nextPageToken")
        if not tok: return out

base = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
over = json.loads(val(s.get(fs + "/public/residents").json()["fields"]["data"]) or "{}")
for slug, p in coll("pages"):
    over[slug] = {**over.get(slug, {}), "name": p.get("name"), "bio": p.get("bio"), "links": p.get("links") or {}}
known = {r["slug"] for r in base}
rs = [{**r, **over.get(r["slug"], {})} for r in base] + [{"slug": k, "new": True, **o} for k, o in over.items() if k not in known]
people = {}
for r in rs:
    if r.get("active") is not False and r.get("slug"):
        people[r["slug"]] = {"slug": r["slug"], "name": r.get("name"), "links": r.get("links") or {}, "page": (not r.get("new")) or bool(r.get("bio")), "seen": 0}
now = dt.datetime.now(dt.timezone.utc)
for uid, m in coll("communityMembers"):
    p = people.get(m.get("slug")) or {"slug": m.get("slug"), "name": m.get("name"), "links": {}, "page": False}
    t = m.get("t"); p["seen"] = dt.datetime.fromisoformat(t.replace("Z", "+00:00")) if t else None
    people[p["slug"]] = p
vis = [p for p in people.values() if p["page"] or (p.get("seen") and p["seen"] > now - dt.timedelta(days=90))]
ig = json.load(open(os.path.join(ROOT, "residents-instagram.json"), encoding="utf-8"))
miss = [p for p in vis if not p["links"].get("instagram") and p["slug"] not in ig]
print(f"visible on list: {len(vis)}, missing Instagram: {len(miss)}")

# whole calendar history
ev_url = f"https://www.googleapis.com/calendar/v3/calendars/{requests.utils.quote(CAL)}/events"
items, tok = [], None
while True:
    r = s.get(ev_url, params={"timeMin": "2018-01-01T00:00:00Z", "timeMax": (now + dt.timedelta(weeks=60)).isoformat(), "singleEvents": "true",
                              "maxResults": 2500, **({"pageToken": tok} if tok else {})}, timeout=60); r.raise_for_status()
    j = r.json(); items += j.get("items", []); tok = j.get("nextPageToken")
    if not tok: break
print("calendar events since 2018:", len(items))
find, by = matcher([{"slug": p["slug"], "name": p["name"] or p["slug"]} for p in people.values()])
for p in sorted(miss, key=lambda x: str(x["name"]).lower()):
    hits = []
    for e in items:
        if e.get("status") == "cancelled": continue
        summ = " ".join(str(e.get("summary", "")).split()); d = e.get("description") or ""
        r = find(summ)
        loose = nkey(p["name"]) and len(nkey(p["name"])) >= 3 and nkey(p["name"]) in nkey(summ + " " + re.sub(r"\(.*?\)", "", d))
        if (r and r["slug"] == p["slug"]) or loose:
            st = e.get("start", {}).get("dateTime", e.get("start", {}).get("date", ""))[:10]
            line = re.search(r"(instagram[^\n]*\n[^\n]*)", d, re.I)
            hits.append((st, summ, ig_handle(d), (line.group(1).replace("\n", " | ")[:110] if line else ""), bool(r and r["slug"] == p["slug"])))
    hits.sort(reverse=True)
    print(f"\n## {p['slug']} | {p['name']} | page={p['page']} | links={sorted(p['links'])} | events={len(hits)}")
    agg = {}
    for h in hits:
        if h[2]:
            a = agg.setdefault((h[2].lower(), h[4]), [0, h[0], h[1]]); a[0] += 1
    for (hh, own), (n, last, summ) in sorted(agg.items(), key=lambda x: x[1][1], reverse=True): print(f"    {hh} own={own} n={n} last={last} as={summ}")
    own = [h for h in hits if h[4]]
    print("    own events:", len(own), "first:", own[-1][0] if own else "-", "with any instagram text:", sum(1 for h in own if h[3]))
