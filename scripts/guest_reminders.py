"""Booking reminders for accepted guest DJs (Dragan 31.12.2026), runs in the calendar sync loop.

Every accepted guest gets a guest slot, or a supporter slot after a donation. The mail with the personal booking link goes out three times: acceptance (or supporter mail) on day 0, then from here on day 7 and day 14 as
long as nothing is booked. With the third mail the guest leaves the list on the admin page (admin/guests.js), and 7 days after it
(day 21) the link ends: guests/{gid} and the open booking keys become "expired".

guests/{gid}.mailN = how many of these mails went out, mailAt = the last one; written by whoever sends one (admin/guests.js,
paypal_donations.py, here). A donation starts over at 1 with the supporter link. A mail sent by hand counts too, the next
reminder then comes 7 days later. Entries without mailN (accepted before this file) are counted once from the sent mails.

"A guest is a guest and a resident is a resident" (Dragan 31.12.2026): whoever becomes a resident before booking loses the guest
link, leaves the list (status "resident", no more of these mails) and gets one extra slot in their tier instead, on top of its
limit: access/{uid}.guestSlotFrom = first month, counted like a prize-wheel extra slot (booking_rules.mjs, resident/app.js).
A guest slot that is booked already is cancelled for the same extra slot if they become a resident within 21 days of the
acceptance (slot, calendar event, promotion row); a booked supporter slot stays and brings no extra slot. The DJ gets the
"extraSlot" mail (portal/notice-mail.js) in both cases."""
import datetime as dt
import hashlib
from zoneinfo import ZoneInfo
from paypal_donations import FS, render, mail_lang, SITE, GUEST_FROM

STEP, MAILS = dt.timedelta(days=7), 3
# became residents within their 21 days, but before this rule was live (names confirmed by Dragan on the merge card): sha256(gid)[:16]
LATE = {"24527d0ecbc355d8", "c3d90ac82cb40414", "de406aba60b131a1"}
TZ = ZoneInfo("Europe/Madrid")


def _t(x):
    return dt.datetime.fromisoformat(x.replace("Z", "+00:00")) if x else None


def donor(g):
    return bool(g.get("supporter") and g.get("supporterKey"))


def count(fs, g, now):
    """(mails, last one) for an entry without mailN. Only mails with the link the guest is entitled to (donors: supporter
    link), delivered ones, and several on one day as one."""
    kind = "guest-supporter" if donor(g) else "guest-accept"
    sent = sorted(t for _, m in fs.query("mail", "to", g["email"]) if m.get("kind") == kind
                  and (m.get("delivery") or {}).get("state") != "ERROR" and (t := _t(m.get("t"))))
    if not sent:
        return 1, _t(g.get("supporterAt") if donor(g) else g.get("approvedAt")) or now
    return len({t.astimezone(TZ).date() for t in sent}), sent[-1]


def resident_login(fs, gid, g):
    """(uid, login) of the guest's active resident login: made from the guest login (wasGuest), same login or same e-mail."""
    hits = fs.query("access", "wasGuest", gid) + fs.query("access", "email", g["email"].strip().lower())
    if g.get("uid"):
        hits.append((g["uid"], fs.get(f"access/{g['uid']}") or {}))
    return next(((u, a) for u, a in hits if a.get("slug") and not a.get("disabled") and a.get("role") not in ("guest", "preview")), None)


def booked(books):
    return any(b.get("status") == "booked" for b in books.values())


def close(fs, books):
    for k, b in books.items():
        if b.get("status") == "open":
            fs.set(f"guestBook/{k}", {"status": "expired"})


def extra_slot(fs, uid, a, gid, now):
    """One extra slot on top of the tier's limit, once per login. False if the login already got one for another entry."""
    if a.get("guestSlotFrom"):
        return a.get("guestSlotGid") == gid
    fs.set(f"access/{uid}", {"guestSlotFrom": now.astimezone(TZ).strftime("%Y-%m"), "guestSlotGid": gid})
    return True


def tell(fs, a, g, now, date=""):
    """The DJ is a resident now: gold look, from the resident address."""
    to = a.get("email") or g["email"]
    fs.add("mail", {"to": to, "kind": "guest-extra-slot", "t": now, "message": render(
        "extraSlot", name=a.get("name") or g.get("name"), date=date, site=SITE, lang=mail_lang(fs, to))})


def booked_guests(fs, now):
    """Guest slots of guests who became residents within 21 days of the acceptance: cancelled, extra slot instead."""
    n, today = 0, now.astimezone(TZ).date().isoformat()
    for gid, g in fs.query("guests", "status", "booked"):
        ok = _t(g.get("approvedAt"))
        if g.get("test") or not g.get("email") or not ok or g.get("bookedBy") != "portal" or g.get("bookedKind") != "guest" \
                or (g.get("airDate") or "") <= today:
            continue
        if now - ok > STEP * MAILS and hashlib.sha256(gid.encode()).hexdigest()[:16] not in LATE:
            continue
        res = resident_login(fs, gid, g)
        if not res:
            continue
        books = {k: fs.get(f"guestBook/{k}") or {} for k in (g.get("supporterKey"), g.get("bookKey")) if k}
        if any(b.get("status") == "booked" and (b.get("kind") or "").startswith("supporter") for b in books.values()):
            continue  # a supporter slot booked in this very minute
        sid = (books.get(g.get("bookKey")) or {}).get("slot")
        slot = fs.get(f"slots/{sid}") if sid else None
        if slot and (slot.get("guestKey") != g["bookKey"] or slot.get("kind") != "guest"):
            continue
        uid, a = res
        if not extra_slot(fs, uid, a, gid, now):
            continue
        if slot:  # the calendar sync then removes the event
            fs.s.delete(f"{fs.base}/slots/{sid}", timeout=30).raise_for_status()
        for k in books:
            fs.set(f"guestBook/{k}", {"status": "expired"})
        if fs.get(f"guestPromo/{gid}"):
            fs.set(f"guestPromo/{gid}", {"status": "void"})  # archive_drive.guest_promotion marks the row, no poster
        fs.set(f"guests/{gid}", {"status": "resident", "residentAt": now, "airDate": "", "airTime": "", "calId": "", "sheetStatus": ""})
        d, h = dt.date.fromisoformat(g["airDate"]), int(g["airTime"][:2])
        tell(fs, a, g, now, f"{d:%A}, {d.day} {d:%B %Y}, {h:02d}:00 – {(h + 1) % 24:02d}:00"); n += 1
    return n


def run(s, project, now=None):
    fs = FS(s, project)
    now = now or dt.datetime.now(dt.timezone.utc)
    cfg, sent, expired, moved = None, 0, 0, 0
    for gid, g in fs.query("guests", "status", "approved"):
        if g.get("test") or not g.get("email"):
            continue
        keys = [k for k in (g.get("supporterKey"), g.get("bookKey")) if k]
        res = resident_login(fs, gid, g)
        if res:
            books = {k: fs.get(f"guestBook/{k}") or {} for k in keys}
            if booked(books):  # booked in this very minute: the calendar sync takes it over next time
                continue
            uid, a = res
            got = extra_slot(fs, uid, a, gid, now)
            close(fs, books)
            fs.set(f"guests/{gid}", {"status": "resident", "residentAt": now}); moved += 1
            if got:
                tell(fs, a, g, now)
            continue
        n, last = int(g.get("mailN") or 0), _t(g.get("mailAt"))
        if not n or not last:
            n, last = count(fs, g, now)
            fs.set(f"guests/{gid}", {"mailN": n, "mailAt": last})
        if now - last < STEP:
            continue
        # booked in this very minute (the calendar sync has not seen it yet), or with another submission: nothing more
        books = {k: fs.get(f"guestBook/{k}") or {} for k in keys}
        if booked(books) or \
                any(x.get("status") == "booked" for i, x in fs.query("guests", "email", g["email"]) if i != gid):
            continue
        if n >= MAILS:
            close(fs, books)
            fs.set(f"guests/{gid}", {"status": "expired", "expiredAt": now}); expired += 1
            continue
        key = g.get("supporterKey") if donor(g) else g.get("bookKey")
        if not key:
            continue
        cfg = cfg if cfg is not None else (fs.get("config/guestMail") or {})
        link, lang = f"{SITE}resident/?guest={key}", mail_lang(fs, g["email"])
        base = dict(name=g.get("name"), title=g.get("title"), site=SITE, lang=lang)
        if donor(g):
            kind, msg = "guest-supporter", render("supporter", cfg={**cfg, "supporterLowLink": link, "supporterHighLink": link}, tier=g["supporter"], **base)
        else:
            kind, msg = "guest-accept", render("accept", cfg={**cfg, "guestLink": link}, **base)
        fs.set(f"guests/{gid}", {"mailN": n + 1, "mailAt": now})  # mark first: never two reminders
        fs.add("mail", {**GUEST_FROM, "to": g["email"], "kind": kind, "t": now, "message": msg}); sent += 1
    cancelled = booked_guests(fs, now)
    return f"guest reminders: {sent} sent, {expired} links expired, {moved} residents by now: extra slot instead, {cancelled} booked guest slots turned into one"
