"""Prize wheel in Mission Control (Dragan, 12.12.2026): every paying resident gets one spin per Patreon payment.

Fair by design: the prize is drawn HERE on the server (secrets.SystemRandom, odds from wheel.json) the moment the payment
shows up on Patreon, and saved in spins/{patreon member id}_{charge date}. The wheel in the resident area (resident/wheel.js)
only turns to the prize that was already drawn; nobody can spin twice or pick a prize, and the Firestore rules only let the
resident set spun = true on their own ticket. All paying residents alike, also those without a page yet (anyone with a login).
Runs with the Patreon logins every few minutes (patreon_logins.run). Which tickets exist is kept in private/spinIssued so
it costs one read per run."""
import datetime as dt, json, os, secrets

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load():
    return json.load(open(os.path.join(ROOT, "wheel.json"), encoding="utf-8"))


def draw(prizes, rnd=secrets.SystemRandom()):
    x = rnd.uniform(0, sum(p["odds"] for p in prizes))
    for p in prizes:
        x -= p["odds"]
        if x < 0:
            return p
    return prizes[-1]


def issue(fs, pay, uid_of, dry=False, today=None):
    """pay: paying Patreon members (sync_patreon.members, paying()); uid_of(member) -> (uid, slug, name) or None."""
    w = load()
    if not w.get("live"):
        return "prize wheel: test mode (wheel.json live=false), no spins issued"
    today = today or dt.date.today()
    issued = set(json.loads((fs.get("private/spinIssued") or {}).get("data") or "[]"))
    new = []
    for m in pay:
        charge = m.get("charge") or ""
        if m.get("charge_status") != "Paid" or len(charge) != 10 or charge < w["from"]:
            continue
        until = dt.date.fromisoformat(charge) + dt.timedelta(days=w["days"])
        tid = f"{m['id']}_{charge}"
        if tid in issued or until <= today:
            continue
        who = uid_of(m)
        if not who:
            continue  # no login yet: picked up in a later run
        uid, slug, name = who
        p = draw(w["prizes"])
        nxt = (dt.date.fromisoformat(charge).replace(day=1) + dt.timedelta(days=32)).strftime("%Y-%m")
        doc = {"uid": uid, "slug": slug, "name": name, "member": m["id"], "charge": charge, "prize": p["key"],
               "until": dt.datetime.combine(until, dt.time(23, 59), dt.timezone.utc), "spun": False, "status": "open",
               "t": dt.datetime.now(dt.timezone.utc), "bonusMonth": nxt if p["key"] == "slot" else "",
               "fee": round((m.get("paid") or 0) / 100, 2), "currency": m.get("currency") or "EUR"}
        if not dry:
            fs.set(f"spins/{tid}", doc, merge=False)
        issued.add(tid); new.append(p["key"])
    if new and not dry:
        keep = sorted(i for i in issued if i.rsplit("_", 1)[-1] >= (today - dt.timedelta(days=400)).isoformat())
        fs.set("private/spinIssued", {"data": json.dumps(keep), "n": len(keep)}, merge=False)
    return f"prize wheel: {'would issue' if dry else 'issued'} {len(new)} spins" + (f" ({', '.join(sorted(new))})" if new else "")
