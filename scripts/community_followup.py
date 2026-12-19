"""Blocked chat messages that ISR wants cleared up personally (Dragan 19.12.2026: "das ist etwas, worauf man reagieren
muss in einem persönlichen Chat. Das kann man dann über Instagram mit ihm klären. Und da brauche ich einen Button").

On the admin page (tab Community, "Blockierte Nachrichten") the button "Claude soll klären" writes communityFollowup/{id}
(id = the blocked entry). This script, in the calendar sync loop (every 5 minutes), puts every new case as a row into the
Google Sheet "ISR Chat – zu klären" in ISR's Google Drive (same Google connection as the archive, archive_drive.py),
created here on the first run; its id is kept in private/chatFollowup. Claude's Instagram DM runs (every 30 minutes, Chrome
on the server) read that sheet, write to the DJ personally on Instagram in the DJ's language, and fill in the columns
"Status" ("erledigt") and "Ergebnis". This script copies Status/Ergebnis back, so the admin page shows them.

Cleared cases go away completely (Dragan 19.12.2026: "Du kannst die blockierten, von dir geklärten Chat-Nachrichten
komplett entfernen ... auch aus dem Admin-Bereich", and "Ja" to doing it automatically from now on): as soon as a row's
Status is "erledigt", the blocked message (community/{ch}/msgs/{id}, unless ISR released it meanwhile), its photo in
Storage, its entry in communityBlocked (admin list) and the case doc are deleted. The sheet row stays as the record.
Open cases are never touched.

Sheet columns: A Fall-ID, B Datum (Ibiza), C DJ, D Instagram, E Sprache, F Kanal, G Grund, H Text (Deutsch),
I Original, J Status, K Ergebnis. Rows are only ever appended, never moved."""
import datetime as dt, json, os, re
from zoneinfo import ZoneInfo
import paypal_donations as pp
import archive_drive

SHEETS = "https://sheets.googleapis.com/v4/spreadsheets"
TITLE = "ISR Chat – zu klären"
HEAD = ["Fall-ID", "Datum (Ibiza)", "DJ", "Instagram", "Sprache", "Kanal", "Grund", "Text (Deutsch)", "Original",
        "Status", "Ergebnis"]
LABEL = {"general": "Resident Chat", "collabs": "Collab Chat", "announcements": "Announcements"}
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def _ig():
    out = {}
    for f in ("residents-instagram.json", "residents-instagram-manual.json"):
        try:
            out.update(json.load(open(os.path.join(ROOT, f))))
        except Exception:
            pass
    return out


def listall(fs, coll):
    out, tok = {}, None
    while True:
        r = fs.s.get(f"{fs.base}/{coll}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30)
        if r.status_code == 404:
            return out
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            out[d["name"].rsplit("/", 1)[1]] = {k: pp._val(v) for k, v in d.get("fields", {}).items()}
        tok = j.get("nextPageToken")
        if not tok:
            return out


DONE = {"erledigt", "geklärt", "geklaert", "done"}


def _purge(fs, cid, c):
    """Removes a cleared case completely (see above). Returns True when done."""
    s = fs.s
    b = fs.get(f"communityBlocked/{cid}") or {}
    ch, msg, img = b.get("ch") or c.get("ch"), b.get("msg") or c.get("msg"), b.get("img") or ""
    if ch and msg:
        m = fs.get(f"community/{ch}/msgs/{msg}")
        if m is not None and m.get("ok") is not True:  # released by ISR in the meantime: the message stays
            im = m.get("img") if isinstance(m.get("img"), dict) else {}
            img = img or (im.get("url") if isinstance(im.get("url"), str) else "")
            r = s.delete(f"{fs.base}/community/{ch}/msgs/{msg}", timeout=30)
            if r.status_code != 404:
                r.raise_for_status()
    if img:
        o = re.search(r"/o/([^?]+)", img)
        if o:
            r = s.delete(f"{archive_drive.GCS}/storage/v1/b/{archive_drive.BUCKET}/o/{o.group(1)}", timeout=30)
            if r.status_code not in (200, 204, 404):
                print(f"chat follow-up: photo of case {cid} not deleted ({r.status_code})")
    for path in (f"communityBlocked/{cid}", f"communityFollowup/{cid}"):
        r = s.delete(f"{fs.base}/{path}", timeout=30)
        if r.status_code != 404:
            r.raise_for_status()
    return True


def run(s, project):
    fs = pp.FS(s, project)
    cases = listall(fs, "communityFollowup")
    if not cases:
        return "chat follow-up: nothing to do"
    a = archive_drive.Archive(s, project)
    if not a.connect():
        return "chat follow-up: no Google connection (admin page, Google Drive verbinden)"
    g = a.g
    state = fs.get("private/chatFollowup") or {}
    sheet = state.get("sheet")
    if not sheet:
        r = g.post(SHEETS, json={"properties": {"title": TITLE}, "sheets": [{"properties": {"title": "Fälle", "gridProperties": {"frozenRowCount": 1}}}]}, timeout=30)
        r.raise_for_status(); sheet = r.json()["spreadsheetId"]
        g.put(f"{SHEETS}/{sheet}/values/Fälle!A1:K1", params={"valueInputOption": "RAW"}, json={"values": [HEAD]}, timeout=30).raise_for_status()
        fs.set("private/chatFollowup", {"sheet": sheet, "url": f"https://docs.google.com/spreadsheets/d/{sheet}/edit"})
    rows = g.get(f"{SHEETS}/{sheet}/values/Fälle!A2:K", timeout=30)
    rows.raise_for_status()
    have = {r[0]: r for r in rows.json().get("values", []) if r}
    ig = _ig()
    new, back, gone = [], 0, 0
    for cid, c in sorted(cases.items(), key=lambda x: str(x[1].get("t") or "")):
        if cid not in have:
            acc = fs.get(f"access/{c.get('uid')}") if c.get("uid") else None
            handle = ig.get(c.get("slug") or "", "")
            when = c.get("t")
            try:
                when = dt.datetime.fromisoformat(str(when).replace("Z", "+00:00")).astimezone(ZoneInfo("Europe/Madrid")).strftime("%d.%m.%Y %H:%M")
            except ValueError:
                when = ""
            new.append([cid, when, c.get("name") or "", ("@" + handle.lstrip("@")) if handle else "", (acc or {}).get("lang") or "",
                        LABEL.get(c.get("ch"), c.get("ch") or ""), c.get("why") or "", c.get("de") or c.get("text") or "",
                        c.get("text") or "", "offen", ""])
        else:
            r = have[cid] + [""] * 11
            status, result = (r[9] or "").strip(), (r[10] or "").strip()
            if status.lower() in DONE:
                gone += _purge(fs, cid, c)
                continue
            if status != (c.get("status") or "") or result != (c.get("result") or ""):
                fs.set(f"communityFollowup/{cid}", {"status": status, "result": result})
                back += 1
    if new:
        g.post(f"{SHEETS}/{sheet}/values/Fälle!A:K:append", params={"valueInputOption": "RAW", "insertDataOption": "INSERT_ROWS"},
               json={"values": new}, timeout=30).raise_for_status()
    return f"chat follow-up: {len(new)} new case(s) in the sheet, {back} status update(s), {gone} cleared case(s) removed"
