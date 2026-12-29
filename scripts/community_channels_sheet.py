"""The last days of the Resident Chat, the Collab Chat and the Blackboard offers (Mission Control) as a Google Sheet tab, so that Claude can keep an
eye on them (Dragan 27.12.2026: nobody should stir up trouble in the Resident Chat). Claude has no login there.

Read only for Claude: nothing written in the tab goes back into the chat. Tab "Resident Chat" of the sheet that
community_inbox.py made ("ISR Chat – Nachrichten an ISR"), oldest message first, rewritten completely every EVERY seconds,
so edits and deleted messages are always up to date. Direct messages between residents are never included."""
import datetime as dt, time
import archive_drive
import community_dm as dmx
import community_moderate as cm
import paypal_donations as pp
from community_followup import SHEETS, _ig
from community_inbox import _ibiza, _now

TAB = "Resident Chat"
HEAD = ["ID", "Datum (Ibiza)", "Chat", "DJ", "Instagram", "Prüfung", "Nachricht (Deutsch)", "Original", "Foto", "Antwort auf"]
DAYS, KEEP = dt.timedelta(days=7), 500
EVERY = 300
_RUN = {"t": 0.0}


def messages(fs, ch, since):
    """All messages of a channel after `since`, oldest first (cm.pending returns at most 100 at a time)."""
    out = []
    while True:
        part = cm.pending(fs, ch, "t", since)
        out += part
        if len(part) < 100:
            return out
        since = part[-1]["_raw"]


def row(ch, m, ig):
    tr = m.get("tr") if isinstance(m.get("tr"), dict) and m.get("trSrc") == m.get("text") else {}
    img = m.get("img") if isinstance(m.get("img"), dict) else {}
    rp = m.get("reply") if isinstance(m.get("reply"), dict) else {}
    text, handle = m.get("text") or "", ig.get(m.get("slug") or "", "")
    check = ("ISR" if m.get("isr") else "ok" if m.get("ok") is True else "Blockiert: " + str(m.get("why") or "")
             if m.get("ok") is False else "Noch nicht geprüft")
    return [m["_id"], _ibiza(dmx.ts(m["_t_raw"])), cm.LABEL[ch], "Ibiza Stardust Radio" if m.get("isr") else m.get("name") or "",
            "@" + handle.lstrip("@") if handle else "", check, tr.get("de") or text, text, img.get("url") or "",
            f"{rp.get('name') or '?'}: {str(rp.get('text') or '')[:200]}" if rp else ""]


def run(s, project):
    if time.time() - _RUN["t"] < EVERY:
        return "chat for Claude: nothing new"
    _RUN["t"] = time.time()
    fs = pp.FS(s, project)
    sheet = (fs.get("private/isrInbox") or {}).get("sheet")
    a = archive_drive.Archive(s, project)
    if not sheet or not a.connect():
        return "chat for Claude: no sheet or no Google connection"
    since, ig = dmx.iso(_now() - DAYS), _ig()
    found = sorted(((ch, m) for ch in cm.CHANNELS if ch in cm.LABEL for m in messages(fs, ch, since)),
                   key=lambda x: dmx.ts(x[1]["_t_raw"]))[-KEEP:]
    rows = [row(ch, m, ig) for ch, m in found]
    url = f"{SHEETS}/{sheet}"
    r = a.g.get(url, params={"fields": "sheets.properties.title"}, timeout=30); r.raise_for_status()
    if TAB not in [x["properties"]["title"] for x in r.json().get("sheets", [])]:
        a.g.post(f"{url}:batchUpdate", timeout=30, json={"requests": [{"addSheet": {"properties": {
            "title": TAB, "gridProperties": {"rowCount": KEEP + 2, "columnCount": 12, "frozenRowCount": 1}}}}]}).raise_for_status()
    # one write for everything: empty rows overwrite what is left of a longer list
    rows += [[""] * len(HEAD)] * (KEEP - len(rows))
    a.g.put(f"{url}/values/'{TAB}'!A1:L{KEEP + 1}", params={"valueInputOption": "RAW"}, timeout=60,
            json={"values": [HEAD + ["Stand (Ibiza)", _ibiza(_now())]] + rows}).raise_for_status()
    return f"chat for Claude: {len(found)} messages"
