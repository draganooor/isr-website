"""Which languages do our residents speak that Mission Control doesn't yet? (Dragan 13.12.2026: whenever a resident
comes from a language area we don't have, add that language, translated by hand, never by machine.)

Mission Control stores the languages of each resident's browser in access/{uid}.langs when they log in
(resident/app.js saveLangs). Here, once a day in the Patreon sync, we take the first browser language of every
active login and compare it with the languages in portal/i18n.js. A new one is written to /tmp/newlangs.txt
("code count" per line); the workflow then opens a GitHub issue "New resident language: xx", once per language.
English browsers and languages we already have are ignored. No names or emails leave Firestore."""
import os, re, sys
from paypal_donations import FS, _val

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def supported():
    """Language codes Mission Control speaks, plus the other codes browsers use for them (nb = no, iw = he ...)."""
    src = open(os.path.join(ROOT, "portal", "i18n.js"), encoding="utf-8").read()
    codes = set()
    for name in ("LANGS", "ALIAS"):
        m = re.search(rf"^(?:export )?const {name} = \{{(.*?)\}};", src, re.S | re.M)
        if not m:
            raise SystemExit(f"resident langs: {name} not found in portal/i18n.js")
        codes |= set(re.findall(r"\b([a-z]{2}):", m.group(1)))
    return codes


def run(s=None, project=None):
    if s is None:
        if not os.environ.get("GCP_SA_KEY"):
            return "resident langs: GCP_SA_KEY missing"
        from sync_calendar import session
        s, project = session()
    fs, have, count, token = FS(s, project), supported(), {}, None
    while True:
        r = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30); r.raise_for_status()
        j = r.json()
        for d in j.get("documents", []):
            f = {k: _val(v) for k, v in d.get("fields", {}).items()}
            langs = f.get("langs") or []
            if f.get("disabled") or not langs or not isinstance(langs[0], str):
                continue
            first = langs[0].lower()[:2]
            if re.fullmatch(r"[a-z]{2}", first) and first not in have:
                count[first] = count.get(first, 0) + 1
        token = j.get("nextPageToken")
        if not token:
            break
    with open("/tmp/newlangs.txt", "w") as out:
        for code, n in sorted(count.items()):
            out.write(f"{code} {n}\n")
    return "resident langs: " + (", ".join(f"{c} ({n})" for c, n in sorted(count.items())) or "all covered")


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    print(run())
