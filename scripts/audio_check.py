"""Checks every new mix from Mission Control and /guest for broken or incomplete audio, right before archive_drive.py copies it
(Dragan 29.12.2026: HELLÄHILL's "Sidequest #07" was a 4 KB file, an export Logic had not finished, and nobody noticed for days).

The browser already refuses such files when the DJ picks them (portal/mp3scan.js, same rules). This is the second look at the file
that really arrived. Result on shows/{id} and guests/{id}: audioMin (minutes of sound) and audioState:
  "ok"        fine
  "bad"       damaged or incomplete: not copied to Drive, no row in the sheets (archive_drive.py), the DJ sees it in Mission Control
  "replaced"  was bad, and the DJ has sent a good file for the same show since
Every bad file is a row in the tab "Kaputte Dateien" of the Google Sheet "ISR Chat – Nachrichten an ISR", which Claude reads twice an
hour and then writes to the DJ. Status there: "offen" (new), "DJ informiert" (Claude), "ersetzt" (set here), and "in Ordnung" (Claude,
when the file is fine after all: it is then taken over like any other)."""
import datetime as dt, tempfile
import requests

TAB = "Kaputte Dateien"
HEAD = ["ID", "Gefunden (Ibiza)", "Art", "DJ", "E-Mail", "Instagram", "Sprache", "Titel", "Sendetermin (Ibiza)", "Problem", "Datei", "Status", "Notiz"]
STATUS = 11                       # column L
GUESTS_PER_RUN = 5                # guest mixes wait for ISR's yes anyway, so older ones are checked bit by bit
MIN_MINUTES, FULL_MINUTES, CUT = 10, 50, 0.9
_V1 = {3: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
       1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]}
_V2 = {3: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]}
_V2[1] = _V2[2]
_RATE = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}


def _head(b, i):
    """(kind, sample rate, samples, length, MPEG 1, mono) of the MP3 frame at i, or None."""
    if i + 4 > len(b) or b[i] != 0xFF or b[i + 1] & 0xE0 != 0xE0:
        return None
    ver, layer, bi, si, pad = b[i + 1] >> 3 & 3, b[i + 1] >> 1 & 3, b[i + 2] >> 4, b[i + 2] >> 2 & 3, b[i + 2] >> 1 & 1
    if ver == 1 or layer == 0 or bi in (0, 15) or si == 3:
        return None
    bps, rate, short = (_V1 if ver == 3 else _V2)[layer][bi] * 1000, _RATE[ver][si], layer == 1 and ver != 3
    n = (12 * bps // rate + pad) * 4 if layer == 3 else (72 if short else 144) * bps // rate + pad
    return ver * 100 + layer * 10 + si, rate, 384 if layer == 3 else 576 if short else 1152, n, ver == 3, b[i + 3] >> 6 == 3


def _claimed(b, i, h):
    u32 = lambda p: int.from_bytes(b[p:p + 4], "big")
    x = i + 4 + ((17 if h[5] else 32) if h[4] else (9 if h[5] else 17))
    if b[x:x + 4] in (b"Xing", b"Info"):
        return u32(x + 8) if u32(x + 4) & 1 else 0
    return u32(i + 50) if b[i + 36:i + 40] == b"VBRI" else 0


def scan(b):
    """(minutes of sound really in the MP3, minutes its header promises or 0)."""
    i = 0
    if b[:3] == b"ID3":
        i = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | b[9] & 127) + (10 if b[5] & 16 else 0)
    kind, secs, claim, first, size = None, 0.0, 0.0, True, len(b)
    while 0 <= i < size:
        h = _head(b, i)
        if h and h[0] != kind:  # start, or sync lost: the next frame must fit
            n = _head(b, i + h[3])
            h = h if n and n[0] == h[0] else None
        if not h:
            kind, i = None, b.find(b"\xff", i + 1)
            continue
        if i + h[3] > size:
            break
        if first:
            first, claim = False, _claimed(b, i, h) * h[2] / h[1]
        kind = h[0]; secs += h[2] / h[1]; i += h[3]
    return secs / 60, claim / 60


def problem(minutes, claim):
    """What is wrong with the file, in German for the sheet, or ""."""
    if minutes < MIN_MINUTES:
        return f"Nur {minutes:.1f}".replace(".", ",") + " Min. lesbarer Ton" if minutes >= 0.1 else "Kein lesbarer Ton"
    if claim and minutes < claim * CUT and minutes < FULL_MINUTES:
        return f"Bricht nach {minutes:.0f} von {claim:.0f} Min. ab"
    return ""


def held(x):
    """True: this file is not taken over (Drive, sheets, programme)."""
    return x.get("audioState") in ("bad", "replaced")


def _load(a, path):
    """The whole file from Firebase Storage; b"" when it isn't there."""
    with tempfile.TemporaryFile() as f:
        r = a.s.get(a.gcs_obj(path), params={"alt": "media"}, stream=True, timeout=120)
        if r.status_code == 404:
            return b""
        r.raise_for_status()
        for part in r.iter_content(1024 * 1024):
            f.write(part)
        f.seek(0)
        return f.read()


def _same_slot(x, y):
    t = lambda z: (z.get("title") or "").strip().casefold()
    return ((x.get("airDate"), x.get("airTime")) == (y.get("airDate"), y.get("airTime")) and bool(x.get("airDate"))) or (bool(t(x)) and t(x) == t(y))


def run(a):
    """a: connected archive_drive.Archive. Never raises for a single file: what can't be checked goes on as before."""
    shows, bad, n = a.query("shows", "status", "new"), [], 0
    # guests: accepted ones first (copied next), then the newest waiting for ISR's decision
    waiting = sorted(a.query("guests", "status", "new"), key=lambda x: x[1].get("t") or "", reverse=True)
    guests = [x for st in ("approved", "booked") for x in a.query("guests", "status", st)] + waiting
    left = GUESTS_PER_RUN
    for coll, docs in (("shows", shows), ("guests", guests)):
        for did, x in docs:
            if x.get("driveId") or not x.get("path") or x.get("audioState"):
                continue
            if coll == "guests":
                if left <= 0:
                    break
                left -= 1
            try:
                data = _load(a, x["path"])
                minutes, claim = scan(data)
                why = problem(minutes, claim)
                if why and len(data) > 5_000_000 and (data[:4] in (b"RIFF", b"FORM", b"fLaC", b"OggS") or data[4:8] == b"ftyp"):
                    why = ""  # sound in another format under the name .mp3 (guest mixes from before 29.12.2026): ISR's tagger converts it
                new = {"audioState": "bad" if why else "ok", "audioMin": int(minutes)}
                a.patch(f"{coll}/{did}", new); x.update(new); n += 1
                if why:
                    x["_why"] = why + f" ({len(data) / 1e6:.2f} MB)".replace(".", ",") if data else "Datei fehlt im Speicher"
                    print(f"audio check: {coll}/{did} is damaged: {x['_why']}")
            except Exception as e:
                print(f"audio check: {coll}/{did} not checked: {type(e).__name__}")
    bad = [(c, i, x) for c, docs in (("shows", shows), ("guests", guests)) for i, x in docs if x.get("audioState") == "bad"]
    if bad:
        _report(a, bad, {"shows": shows, "guests": guests})
    return f"audio check: {n} checked, {len(bad)} damaged"


def _report(a, bad, docs):
    from community_followup import SHEETS, _ig
    from zoneinfo import ZoneInfo
    sheet = (a.get("private/isrInbox") or {}).get("sheet")
    if not sheet:
        print("audio check: no sheet for the report"); return
    url = f"{SHEETS}/{sheet}"
    r = a.g.get(url, params={"fields": "sheets.properties.title"}, timeout=30); r.raise_for_status()
    if TAB not in [p["properties"]["title"] for p in r.json().get("sheets", [])]:
        a.g.post(f"{url}:batchUpdate", timeout=30, json={"requests": [{"addSheet": {"properties": {
            "title": TAB, "gridProperties": {"rowCount": 500, "columnCount": len(HEAD), "frozenRowCount": 1}}}}]}).raise_for_status()
        a.g.put(f"{url}/values/'{TAB}'!A1", params={"valueInputOption": "RAW"}, json={"values": [HEAD]}, timeout=30).raise_for_status()
    r = a.g.get(f"{url}/values/'{TAB}'!A2:M", timeout=30); r.raise_for_status()
    rows = {row[0]: (n, row + [""] * (len(HEAD) - len(row))) for n, row in enumerate(r.json().get("values", []), 2) if row}

    def status(n, text):
        a.g.put(f"{url}/values/'{TAB}'!L{n}", params={"valueInputOption": "RAW"}, json={"values": [[text]]}, timeout=30).raise_for_status()

    ig, new = _ig(), []
    now = dt.datetime.now(ZoneInfo("Europe/Madrid")).strftime("%d.%m.%Y %H:%M")
    for coll, did, x in bad:
        rid = f"{coll}/{did}"
        n, row = rows.get(rid, (0, None))
        if row and row[STATUS].strip().lower() == "in ordnung":  # Claude listened: fine after all
            a.patch(rid, {"audioState": "ok"}); continue
        # a good file for the same show since then (same login, or same e-mail for guests)
        who = lambda y: {k for k in (y.get("uid"), (y.get("email") or "").strip().lower()) if k}
        better = any(i != did and y.get("audioState") == "ok" and who(x) & who(y) and (y.get("t") or "") > (x.get("t") or "")
                     and (coll == "guests" or _same_slot(x, y)) for i, y in docs[coll])
        if better:
            if n:
                status(n, "ersetzt")
            a.patch(rid, {"audioState": "replaced"}); continue
        if row:
            continue
        acc = (a.get(f"access/{x['uid']}") or {}) if x.get("uid") else {}
        handle = (x.get("instagram") or ig.get(x.get("slug") or "", "")).lstrip("@")
        when = (".".join(reversed(x["airDate"].split("-"))) + " " + (x.get("airTime") or "")).strip() if x.get("airDate") else ""
        new.append([rid, now, "Resident-Show" if coll == "shows" else "Gast-Mix", x.get("name") or "", x.get("email") or acc.get("email") or "",
                    "@" + handle if handle else "", acc.get("lang") or "", x.get("title") or "", when,
                    x.get("_why") or f"Nur {x.get('audioMin') or 0} Min. Ton", x.get("origName") or x.get("fileName") or "", "offen", ""])
    if new:
        a.g.post(f"{url}/values/'{TAB}'!A:M:append", params={"valueInputOption": "RAW", "insertDataOption": "INSERT_ROWS"},
                 json={"values": new}, timeout=30).raise_for_status()
