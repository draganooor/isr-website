"""New ISR Story into the Mission Control Resident Chat (#general) as ISR: a few words, the link, that it is our own
story, and where to read all of them (Dragan 29.12.2026).

Usage: python story_community.py SLUG    (a story in articles.json; runs in the action "Publish article")
Waits until the page is live. The message id comes from the slug, so a story is never posted twice.
"""
import datetime as dt, json, os, sys, time
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
import paypal_donations as pp

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def text(a, site):
    return (f"📰 New ISR Story, written by us: {a['title']}\n\n{site}/news/{a['slug']}/\n\n"
            f"You can read all our own stories any time under \"ISR Stories\" in the news section of our website: {site}/news/")


def main(slug):
    site = "https://" + open(os.path.join(ROOT, "CNAME")).read().strip()
    a = next((x for x in json.load(open(os.path.join(ROOT, "articles.json"), encoding="utf-8")) if x["slug"] == slug), None)
    if not a:
        raise SystemExit("no story with this slug")
    info = json.loads(os.environ["GCP_SA_KEY"])
    s = AuthorizedSession(service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/datastore"]))
    fs = pp.FS(s, info["project_id"])
    mid = "story-" + slug
    if fs.get(f"community/general/msgs/{mid}"):
        print("already posted"); return
    for i in range(40):  # GitHub Pages needs a few minutes after the push
        if requests.get(f"{site}/news/{slug}/", timeout=30).status_code == 200:
            break
        time.sleep(15)
    else:
        raise SystemExit("story page is not live yet, not posted")
    now = dt.datetime.now(dt.timezone.utc)
    doc = {"uid": "isr", "slug": "", "name": "Ibiza Stardust Radio", "isr": True, "text": text(a, site), "t": now}
    r = s.post(f"{fs.base}/community/general/msgs", params={"documentId": mid}, timeout=30,
               json={"fields": {k: pp._enc(v) for k, v in doc.items()}})
    if r.status_code == 409:
        print("already posted"); return
    r.raise_for_status()
    fs.set("communityMeta/last", {"general": now})  # unread dot, push and translation
    print("posted:", bool(fs.get(f"community/general/msgs/{mid}")))


if __name__ == "__main__":
    main(sys.argv[1])
