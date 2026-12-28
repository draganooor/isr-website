"""Messages residents write to ISR in Mission Control ("Chat with ISR"), answered by Claude (Dragan 22.12.2026: "Du liest
dann die Nachrichten im Admin und versuchst sie zu beantworten").

Claude has no admin login, so the calendar sync loop (once a minute) carries the messages to a Google Sheet in ISR's own
Google Drive and the answers back into the chat (same Google connection as community_followup.py):
  1. Every new resident message in a conversation with ISR (community_dm.py) that ISR hasn't answered yet becomes a row in
     "ISR Chat – Nachrichten an ISR", Status "offen". It waits for the watchdog and the German translation (WAIT at most).
     Messages the watchdog blocked (complaints about ISR, for example) come too, with the reason in "Hinweis".
  2. Claude writes "Antwort" and sets Status "senden". This script posts it as "Ibiza Stardust Radio", like an answer from
     the admin page, and sets "gesendet". Translation and push notification follow as for every other message.
  3. If somebody answers on the admin page first, the row becomes "im Admin beantwortet" and a waiting answer is not sent
     (Status "trotzdem senden" sends it all the same).
Other values of Status ("wartet auf Dragan", "erledigt") are Claude's own notes and stay untouched.

An answer is never posted twice: its id comes from the row and the text. A new text with Status "senden" in the same row
is a further message. Columns: see HEAD; rows are only appended, never moved. The sheet's id and the state are in
private/isrInbox (server only): d = newest activity handled, done = the last rows added, open = number of open rows."""
import datetime as dt, hashlib, time
from zoneinfo import ZoneInfo
import archive_drive
import community_dm as dmx
import paypal_donations as pp
from community_followup import SHEETS, _ig

TITLE, TAB = "ISR Chat – Nachrichten an ISR", "Nachrichten"
HEAD = ["ID", "Datum (Ibiza)", "DJ", "Instagram", "Sprache", "Hinweis", "Nachricht (Deutsch)", "Original", "Foto",
        "Verlauf davor", "Antwort", "Status", "Gesendet (Ibiza)", "Zeit (UTC)"]
BACKFILL = dt.timedelta(days=7)
WAIT = dt.timedelta(minutes=3)
RECHECK = 300  # seconds: without open rows the sheet is still read this often (a further answer in a finished row)
MAXLEN = 2000  # as in portal/community.js
SEND, FORCE = "senden", "trotzdem senden"
ADMIN_DONE = "im Admin beantwortet"
_READ = {"t": 0.0}  # when this job last read the sheet


def _now():
    return dt.datetime.now(dt.timezone.utc)


def _ibiza(d):
    return d.astimezone(ZoneInfo("Europe/Madrid")).strftime("%d.%m.%Y %H:%M")


def reply_id(row_id, text):
    return "claude" + hashlib.sha256(f"{row_id}\n{text}".encode()).hexdigest()[:24]


def by_admin(m):
    """ISR wrote this message on the admin page (not Claude through this script)."""
    return bool(m.get("isr")) and not m["_id"].startswith("claude")


def answered(fs, cid, since):
    return any(by_admin(m) for m in dmx.messages(fs, cid, "t", since))


def collect(fs, since):
    """(new resident messages without an answer from ISR, newest activity that is completely handled)."""
    out, upto, waiting = [], since, False
    for c in dmx.active(fs, dmx.back(since)):
        if "isr" in c["m"]:
            msgs = dmx.messages(fs, c["_id"], "t", dmx.back(since))
            # only ISR's own answers count: Claude may answer one message while the next one is still being checked
            last_isr = max((dmx.ts(m["_t_raw"]) for m in msgs if by_admin(m)), default=None)
            for m in msgs:
                t = dmx.ts(m["_t_raw"])
                if m.get("isr") or (last_isr and last_isr > t):
                    continue
                ready = "ok" in m and (m["ok"] is False or m.get("trSrc") == m["text"])
                if not ready and _now() - t < WAIT:
                    waiting = True
                    continue
                out.append((c, m))
        if c["_a"] and dmx.ts(c["_a"]) > dmx.ts(upto):
            upto = c["_a"]
    return out, since if waiting else upto


def row(fs, c, m, ig):
    uid = next(u for u in c["m"] if u != "isr")
    handle = ig.get((c.get("s") or {}).get(uid) or m.get("slug") or "", "")
    tr = m.get("tr") if isinstance(m.get("tr"), dict) and m.get("trSrc") == m["text"] else {}
    img = m.get("img") if isinstance(m.get("img"), dict) else {}
    note = ""
    if m.get("ok") is False:
        note = "Blockiert: " + str(m.get("why") or "")
    elif "ok" not in m:
        note = "Noch nicht geprüft"
    return [f"{c['_id']}/{m['_id']}", _ibiza(dmx.ts(m["_t_raw"])), dmx.name_of(c, uid), "@" + handle.lstrip("@") if handle else "",
            (fs.get(f"access/{uid}") or {}).get("lang") or "", note, tr.get("de") or m["text"], m["text"], img.get("url") or "",
            "\n".join(dmx.context(fs, c["_id"], m["_t_raw"])), "", "offen", "", m["_t_raw"]]


def post(fs, cid, mid, text):
    """One message from ISR, the same fields as from the admin page (portal/community.js). False: it is already there."""
    now = {"timestampValue": dmx.iso(_now())}
    r = fs.s.post(f"{fs.base}/dms/{cid}/msgs", params={"documentId": mid}, timeout=30, json={"fields": {
        "uid": pp._enc("isr"), "slug": pp._enc(""), "name": pp._enc("Ibiza Stardust Radio"), "isr": pp._enc(True),
        "text": pp._enc(text), "t": now}})
    if r.status_code != 409:
        r.raise_for_status()
    # also after a 409: the last run may have stopped between the message and this
    if r.status_code != 409 or (fs.get(f"dms/{cid}") or {}).get("lu") != "isr":
        fs.s.patch(f"{fs.base}/dms/{cid}", timeout=30,
                   params=[("updateMask.fieldPaths", f) for f in ("lt", "lu", "a", "r.isr")] + [("currentDocument.exists", "true")],
                   json={"fields": {"lt": now, "lu": pp._enc("isr"), "a": now, "r": {"mapValue": {"fields": {"isr": now}}}}}).raise_for_status()
        fs.s.patch(f"{fs.base}/communityMeta/last", params=[("updateMask.fieldPaths", "dm")], json={"fields": {"dm": now}},
                   timeout=30).raise_for_status()  # wakes the translation
    return r.status_code != 409


def run(s, project):
    fs = pp.FS(s, project)
    state = fs.get("private/isrInbox") or {}
    since = state.get("d") if dmx.ts(state.get("d")) else dmx.iso(_now() - BACKFILL)
    done = [x for x in state.get("done") or [] if isinstance(x, str)]
    found, upto = collect(fs, since)
    fresh = [(c, m) for c, m in found if f"{c['_id']}/{m['_id']}" not in done]
    if not fresh and not state.get("open") and not (state.get("sheet") and time.time() - _READ["t"] > RECHECK):
        if upto != state.get("d"):
            fs.set("private/isrInbox", {"d": upto})
        return "messages to ISR: nothing new"
    a = archive_drive.Archive(s, project)
    if not a.connect():
        return "messages to ISR: no Google connection (admin page, Google Drive verbinden)"
    g, sheet = a.g, state.get("sheet")
    if not sheet:
        r = g.post(SHEETS, json={"properties": {"title": TITLE}, "sheets": [{"properties": {"title": TAB, "gridProperties": {"frozenRowCount": 1}}}]}, timeout=30)
        r.raise_for_status(); sheet = r.json()["spreadsheetId"]
        fs.set("private/isrInbox", {"sheet": sheet, "url": f"https://docs.google.com/spreadsheets/d/{sheet}/edit"})
        g.put(f"{SHEETS}/{sheet}/values/{TAB}!A1:N1", params={"valueInputOption": "RAW"}, json={"values": [HEAD]}, timeout=30).raise_for_status()
    r = g.get(f"{SHEETS}/{sheet}/values/{TAB}!A2:N", timeout=30); r.raise_for_status()
    _READ["t"] = time.time()
    rows = [x + [""] * (len(HEAD) - len(x)) for x in r.json().get("values", [])]

    def mark(i, status, sent=""):
        g.put(f"{SHEETS}/{sheet}/values/{TAB}!L{i}:M{i}", params={"valueInputOption": "RAW"}, json={"values": [[status, sent]]},
              timeout=30).raise_for_status()

    sent = open_ = 0
    for i, x in enumerate(rows, 2):
        status, text = x[11].strip().lower(), x[10].strip()
        cid, _, mid = x[0].partition("/")
        if status not in ("offen", SEND, FORCE, "wartet auf dragan") or not mid or not dmx.ts(x[13]):
            continue
        if status != FORCE and answered(fs, cid, x[13]):
            mark(i, ADMIN_DONE, x[12]); continue
        if status not in (SEND, FORCE):
            open_ += 1; continue
        if not text or len(text) > MAXLEN:
            mark(i, "Fehler: Antwort fehlt" if not text else f"Fehler: Antwort länger als {MAXLEN} Zeichen", x[12]); continue
        sent += post(fs, cid, reply_id(x[0], text), text)
        mark(i, "gesendet", _ibiza(_now()))
    have, ig = {x[0] for x in rows}, _ig()
    new = [row(fs, c, m, ig) for c, m in fresh if f"{c['_id']}/{m['_id']}" not in have]
    if new:
        g.post(f"{SHEETS}/{sheet}/values/{TAB}!A:N:append", params={"valueInputOption": "RAW", "insertDataOption": "INSERT_ROWS"},
               json={"values": new}, timeout=30).raise_for_status()
    fs.set("private/isrInbox", {"d": upto, "done": (done + [f"{c['_id']}/{m['_id']}" for c, m in fresh])[-300:], "open": open_ + len(new)})
    return f"messages to ISR: {len(new)} new in the sheet, {sent} answer(s) sent, {open_ + len(new)} open"
