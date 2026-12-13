"""Prize wheel in Mission Control (Dragan, 12./13.12.2026): every DJ with a Mission Control login gets one spin per month.

When (Dragan 13.12.: the spin should come shortly after the payment, but payment is never named as the condition):
- residents who pay monthly on Patreon: the month's spin opens as soon as this month's payment is through
  (so it always comes right after their payment; declined payment = login locked = no spin)
- everyone else with a working login (yearly payers, logins without Patreon): on the 1st of the month
Payment is not a condition: every active login gets exactly one spin a month either way.

Fair by design: the prize is drawn HERE on the server (secrets.SystemRandom, odds in wheel.json) when the spin opens, and
saved in spins/{uid}_{YYYY-MM}. The wheel in the resident area (resident/wheel.js) only turns to the prize that was already
drawn; nobody can spin twice or pick a prize, and the Firestore rules only let the resident set spun = true on their own
ticket. Runs with the Patreon logins every few minutes (patreon_logins.run). Which tickets exist is kept in
private/spinIssued so it costs one read per run. wheel.json "live": false = test mode, nothing is issued."""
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


def plan(acc, pay, uid_of, today):
    """Which logins get this month's spin now: {uid: (slug, name, opened on)}.
    acc: logins from access/ (uid, slug, name, disabled); pay: paying Patreon members; uid_of(member) -> (uid, slug, name)."""
    month = today.strftime("%Y-%m")
    monthly = {}  # uid -> charge date this month, or "" while this month's payment is still to come
    for m in pay:
        who = uid_of(m)
        if not who or int(m.get("cadence") or 1) != 1:
            continue  # yearly payers: like everyone else, on the 1st
        c = m.get("charge") or ""
        ok = m.get("charge_status") == "Paid" and c[:7] == month
        monthly[who[0]] = c if ok else monthly.get(who[0], "")
    out = {}
    for a in acc:
        uid = a.get("uid")
        if not uid or a.get("disabled"):
            continue
        if uid in monthly:
            if monthly[uid]:
                out[uid] = (a.get("slug") or "", a.get("name") or "", monthly[uid])
        else:
            out[uid] = (a.get("slug") or "", a.get("name") or "", month + "-01")
    return out


def issue(fs, acc, pay, uid_of, dry=False, today=None):
    w = load()
    if not w.get("live"):
        return "prize wheel: test mode (wheel.json live=false), no spins issued"
    today = today or dt.datetime.now(dt.timezone.utc).date()
    if today.isoformat() < w["from"]:
        return f"prize wheel: starts {w['from']}"
    month = today.strftime("%Y-%m")
    issued = set(json.loads((fs.get("private/spinIssued") or {}).get("data") or "[]"))
    new = []
    for uid, (slug, name, opened) in plan(acc, pay, uid_of, today).items():
        tid = f"{uid}_{month}"
        if tid in issued:
            continue
        p = draw(w["prizes"])
        until = dt.date.fromisoformat(opened) + dt.timedelta(days=w["days"])
        nxt = (today.replace(day=1) + dt.timedelta(days=32)).strftime("%Y-%m")
        doc = {"uid": uid, "slug": slug, "name": name, "month": month, "charge": opened, "prize": p["key"],
               "until": dt.datetime.combine(until, dt.time(23, 59), dt.timezone.utc), "spun": False, "status": "open",
               "t": dt.datetime.now(dt.timezone.utc), "bonusMonth": nxt if p["key"] == "slot" else ""}
        if not dry:
            fs.set(f"spins/{tid}", doc, merge=False)
        issued.add(tid); new.append(p["key"])
    if new and not dry:
        keep = sorted(i for i in issued if i.rsplit("_", 1)[-1] >= (today - dt.timedelta(days=400)).strftime("%Y-%m"))
        fs.set("private/spinIssued", {"data": json.dumps(keep), "n": len(keep)}, merge=False)
    return f"prize wheel: {'would issue' if dry else 'issued'} {len(new)} spins" + (f" ({', '.join(sorted(new))})" if new else "")
