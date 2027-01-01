"""New Year's greeting to every active Resident DJ (Dragan 01.01.2027), started by hand: Actions -> "New Year mail".

Goes to every resident login (access/: not a guest, preview or admin login, not locked, not the test login; every paying
resident has one, with or without a page), once per DJ, from the resident address (default sender residents@), in the language the DJ
picked in Mission Control, else English (portal/new-year-mail.js). Skips everyone on the contact block list (scripts/contacts.py).
MODE=count writes and sends nothing. Who got it is noted (only as a hash) in adminconfig/newyear2027 before each mail,
so a second run never sends twice. Prints numbers only, never names or addresses."""
import collections, datetime as dt, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from paypal_donations import FS, render, SITE
import contacts

DOC = "adminconfig/newyear2027"


def recipients(docs, block, done):
    """[(key, address, name, language)], and why the others are left out. docs: (id, access document)."""
    out, seen, left = [], set(), collections.Counter()
    for _, a in docs:
        if a.get("role") in ("guest", "preview", "admin") or a.get("test"):
            left["no resident login"] += 1; continue
        if a.get("disabled"):
            left["locked"] += 1; continue
        mail = contacts.norm_mail(a.get("email"))
        if not contacts.valid(mail):
            left["no valid address"] += 1; continue
        k, pid = contacts.key(mail), a.get("pid")
        if k in seen or (pid and pid in seen):
            left["second login"] += 1; continue
        seen |= {k, pid} if pid else {k}
        if k in block:
            left["blocked: " + block[k][0]] += 1; continue
        if k in done:
            left["has it already"] += 1; continue
        out.append((k, mail, " ".join((a.get("name") or "").split()) or "DJ", (a.get("lang") or "en").lower()))
    return out, left


def main():
    from sync_calendar import session
    s, project = session()
    fs = FS(s, project)
    db = contacts.load(fs)
    done = json.loads((fs.get(DOC) or {}).get("data") or "[]")
    todo, left = recipients(contacts.all_docs(s, fs, "access"), db.block, set(done))
    print("to send:", len(todo), "| left out:", dict(left))
    print("languages:", dict(collections.Counter(t[3] for t in todo).most_common()))
    print("without unsubscribe link (not in the contact list):", sum(1 for t in todo if not (db.by.get(t[0]) or {}).get("u")))
    if os.environ.get("MODE") != "send":
        print("count only, nothing sent"); return
    s.get(SITE + "img/new-year-2027.jpg", timeout=30).raise_for_status()  # the picture has to be online first
    gap, start = float(os.environ.get("GAP") or 5), dt.datetime.now(dt.timezone.utc)
    for i, (k, mail, name, lang) in enumerate(todo):
        msg = render("new-year", name=name, site=SITE, lang=lang, unsub=(db.by.get(k) or {}).get("u") or "")
        done.append(k)
        fs.set(DOC, {"data": json.dumps(done)})  # noted first: never two greetings
        fs.add("mail", {"to": mail, "kind": "new-year", "t": dt.datetime.now(dt.timezone.utc), "message": msg})
        if i < len(todo) - 1:
            time.sleep(gap)
    print("queued:", len(todo))
    states = {}
    for _ in range(20):
        time.sleep(15)
        states = collections.Counter(((m.get("delivery") or {}).get("state") or "WAITING") for _, m in fs.query("mail", "kind", "new-year"))
        if set(states) <= {"SUCCESS", "ERROR"}:
            break
    print("delivery:", dict(states))


if __name__ == "__main__":
    main()
