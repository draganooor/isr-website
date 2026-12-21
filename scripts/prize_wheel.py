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
import datetime as dt, html, json, os, secrets

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load():
    """wheel.json as it is on main right now (the sync job's checkout can be hours old, so "live" takes effect within
    minutes), else the local copy."""
    try:
        import requests
        r = requests.get("https://raw.githubusercontent.com/draganooor/isr-website/main/wheel.json", timeout=30)
        r.raise_for_status(); return r.json()
    except Exception:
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


def first_next(today):
    return (today.replace(day=1) + dt.timedelta(days=32)).replace(day=1)


def next_spins(pay, uid_of, today):
    """uid -> the latest day of the next spin, "YYYY-MM-DD" (Dragan 19.12.2026: show the day, not "next month"): monthly
    Patreon payers = their next charge (old residents the 1st, new ones since Nov. 2026 the day they joined) + 7 days, as
    the spin opens once that payment is through. Yearly payers and logins without Patreon: the 1st of next month."""
    out = {}
    for m in pay:
        who = uid_of(m)
        if not who or int(m.get("cadence") or 1) != 1:
            continue
        try:
            d = dt.date.fromisoformat((m.get("next") or "")[:10])
        except ValueError:
            continue
        if d <= today:
            continue
        out[who[0]] = (d + dt.timedelta(days=7)).isoformat()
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
    yearly = {who[0] for who in (uid_of(m) for m in pay if int(m.get("cadence") or 1) != 1) if who}
    new = []
    for uid, (slug, name, opened) in plan(acc, pay, uid_of, today).items():
        tid = f"{uid}_{month}"
        if tid in issued:
            continue
        p = draw(w["prizes"])
        until = dt.date.fromisoformat(opened) + dt.timedelta(days=w["days"])
        doc = {"uid": uid, "slug": slug, "name": name, "month": month, "charge": opened, "prize": p["key"],
               "until": dt.datetime.combine(until, dt.time(23, 59), dt.timezone.utc), "spun": False, "status": "open",
               "t": dt.datetime.now(dt.timezone.utc), "bonusMonth": month if p["key"] == "slot" else "",
               "yearly": uid in yearly, "odds": json.dumps(sorted((q["key"], q["odds"]) for q in w["prizes"] if q["odds"]))}  # free month for yearly payers = membership one month longer (Dragan 16.12.)
        if not dry:
            fs.set(f"spins/{tid}", doc, merge=False)
            try:  # app push "your spin is ready" (resident_push.py, Dragan 21.12.2026)
                import resident_push
                resident_push.spin(fs.s, fs.base.split("/projects/")[1].split("/")[0], uid)
            except Exception as e:
                print("spin push failed:", e)
        issued.add(tid); new.append(p["key"])
    # Dragan 17.12.2026: the prize is drawn when the spin opens, so spins opened before an odds change still carried the
    # old odds (no shop vouchers in December). Spins not turned yet are drawn again whenever the odds change; nobody has
    # seen their prize, so this is fair. "odds" on the ticket = the odds it was drawn with.
    sig = json.dumps(sorted((p["key"], p["odds"]) for p in w["prizes"] if p["odds"]))
    redrawn = 0
    nxt = next_spins(pay, uid_of, today)
    try:
        for tid, x in fs.query("spins", "month", month):
            # the day shown in Mission Control for the next spin (Dragan 19.12.2026): next Patreon charge + 7 days
            n = nxt.get(x.get("uid")) or first_next(today).isoformat()
            if not x.get("test") and x.get("nextSpin") != n and not dry:
                fs.set(f"spins/{tid}", {"nextSpin": n})
            if x.get("spun") or x.get("test") or x.get("odds") == sig or str(x.get("until") or "") < dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S"):
                continue
            p = draw(w["prizes"])
            if not dry:
                fs.set(f"spins/{tid}", {"prize": p["key"], "odds": sig, "bonusMonth": month if p["key"] == "slot" else ""})
            redrawn += 1
    except Exception as e:
        print("prize wheel redraw failed:", e)
    if new and not dry:
        keep = sorted(i for i in issued if i.rsplit("_", 1)[-1] >= (today - dt.timedelta(days=400)).strftime("%Y-%m"))
        fs.set("private/spinIssued", {"data": json.dumps(keep), "n": len(keep)}, merge=False)
    return f"prize wheel: {'would issue' if dry else 'issued'} {len(new)} spins" + (f" ({', '.join(sorted(new))})" if new else "") + (f", redrawn {redrawn} open spins (new odds)" if redrawn else "")


ISR = "info@ibizastardustradio.com"
DE_MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]


def refund_plan(m, spun_on, later=False):
    """What ISR refunds for a won free residency month (Dragan 15.12.2026: the NEXT month is free, ISR refunds that
    Patreon payment by hand). m = the Patreon member or None. Returns (short line for the admin to-do, month YYYY-MM)."""
    if not m:
        return "Kein Patreon-Konto gefunden: nichts zu erstatten, Monat bei Bedarf anders gutschreiben.", ""
    amount = f"{(m.get('paid') or 0) / 100:.2f} {m.get('currency') or ''}".strip()
    if int(m.get("cadence") or 1) != 1:
        return (f"Zahlt jährlich ({amount}, nächste Zahlung {m.get('next') or '?'}): Mitgliedschaft wird automatisch um "
                f"1 Monat verlängert (Zugang zu Mission Control und Seite bleibt 1 Monat länger, falls das Jahr nicht verlängert "
                f"wird). Bei Patreon selbst ist nichts zu tun, nichts erstatten."), "yearly"
    nxt = m.get("next") or ""
    if not nxt:
        d = spun_on.replace(day=1) + dt.timedelta(days=32)
        nxt = d.replace(day=min(int((m.get("charge") or "0000-00-01")[8:10] or 1), 28)).isoformat()
    month = nxt[:7]
    if later:  # won from 19.12.2026 on (Dragan): refunded only once the payment of the month after is in too
        y, n = int(month[:4]), int(month[5:7])
        m2 = f"{y + 1}-01" if n == 12 else f"{y}-{n + 1:02d}"
        return (f"Gratismonat = {DE_MONTHS[n - 1]} {month[:4]}: die Patreon-Zahlung dafür (fällig am {nxt}, {amount}) ERST "
                f"erstatten, wenn auch die Zahlung für {DE_MONTHS[int(m2[5:7]) - 1]} {m2[:4]} eingegangen ist (Residency dann noch "
                f"aktiv), spätestens eine Woche danach. Ist die Residency vorher beendet oder die Zahlung abgelehnt: nichts erstatten."), month
    return (f"Patreon-Zahlung für {DE_MONTHS[int(month[5:7]) - 1]} {month[:4]} (fällig am {nxt}, {amount}) "
            f"nach Eingang bei Patreon erstatten, spätestens eine Woche danach (so steht es im Gewinntext)."), month


def refund_mail(x, m, line):
    e = html.escape
    names = ", ".join(n for n in (m or {}).get("names") or [] if n) or "?"
    rows = [("DJ", x.get("name") or ""), ("Seite", x.get("slug") or "–"), ("Patreon-Name", names),
            ("Patreon-Mail", (m or {}).get("email") or "–"), ("Patreon-Stufe", (m or {}).get("tier") or "–"),
            ("Patreon-Mitglied-ID", (m or {}).get("id") or "–"), ("Gedreht am", (x.get("spunAt") or "")[:10] if isinstance(x.get("spunAt"), str) else "")]
    auto = "automatisch um" in line
    after = "Läuft automatisch, im Admin schon erledigt." if auto else "Danach im Admin (Tab Glücksrad) auf „Erledigt ✓“."
    text = "Glücksrad: Gratismonat Residency gewonnen.\n" + "\n".join(f"{k}: {v}" for k, v in rows) + f"\n\nZu tun: {line}\n{after}"
    body = ("<div style='font:15px/22px Helvetica,Arial,sans-serif;color:#222'><p>🎡 <b>Glücksrad: Gratismonat Residency gewonnen</b></p><p>"
            + "<br>".join(f"{e(k)}: <b>{e(str(v))}</b>" for k, v in rows if v)
            + f"</p><p><b>Zu tun:</b> {e(line)}</p><p>{e(after)}{'' if auto else ' Dem DJ kurz Bescheid geben, wenn erstattet ist.'}</p></div>")
    return {"to": ISR, "kind": "wheel-residency", "message": {"subject": f"GLÜCKSRAD GRATISMONAT: {x.get('name')} – {'1 Monat verlängert' if auto else 'erstatten'}", "text": text, "html": body}}


def notify(fs, pay, uid_of, dry=False):
    """Free residency month won (spun, real ticket): mail info@ once with who it is on Patreon and which payment to refund,
    and keep the same line on the ticket for the admin to-do (spins/{id}.refund)."""
    try:
        won = [(i, x) for i, x in fs.query("spins", "prize", "residency") if x.get("spun") and not x.get("test") and not x.get("notified")]
    except Exception as e:
        return f"prize wheel notify failed: {e}"
    if not won:
        return ""
    by_uid = {}
    for m in pay:
        who = uid_of(m)
        if who:
            by_uid[who[0]] = m
    now = dt.datetime.now(dt.timezone.utc)
    for i, x in won:
        m = by_uid.get(x.get("uid"))
        line, month = refund_plan(m, now.date(), str(x.get("spunAt") or "") >= "2026-12-19T07:00:00")
        if not dry:
            done = {}
            if month == "yearly":  # one more month on the membership (sync_patreon.EXTRA / expiry())
                ex = json.loads((fs.get("private/extraMonths") or {}).get("data") or "{}")
                ex[m["id"]] = int(ex.get(m["id"], 0) or 0) + 1
                fs.set("private/extraMonths", {"data": json.dumps(ex, sort_keys=True), "n": len(ex)}, merge=False)
                done = {"status": "done", "doneAt": now, "refundMonth": ""}
            fs.add("mail", {**refund_mail(x, m, line), "t": now})
            fs.set(f"spins/{i}", {"notified": now, "refund": line, "refundMonth": month, **done})
    return f"; free month mails: {len(won)}"


def board(fs, dry=False):
    """Blackboard in the residents' community chat (Dragan 16.12.2026): every real win (no blanks, no tests) appears as
    communityWins/{spin id} {uid, name, prize, t}. The winner's page writes it right after the spin (resident/wheel.js,
    firestore.rules); this catches the ones that page missed. spins.board = done, so each spin is looked at once."""
    try:
        spun = [(i, x) for i, x in fs.query("spins", "spun", True) if not x.get("test") and not x.get("board")]
    except Exception as e:
        return f"; prize wheel board failed: {e}"
    n = 0
    for i, x in spun:
        if x.get("prize") and x["prize"] != "none" and not fs.get(f"communityWins/{i}"):
            try:
                t = dt.datetime.fromisoformat(str(x.get("spunAt") or "").replace("Z", "+00:00"))
            except ValueError:
                t = dt.datetime.now(dt.timezone.utc)
            if not dry:
                fs.set(f"communityWins/{i}", {"uid": x.get("uid") or "", "name": x.get("name") or "", "prize": x["prize"], "t": t}, merge=False)
            n += 1
        if not dry:
            fs.set(f"spins/{i}", {"board": True})
    return f"; board: {n}" if n else ""
