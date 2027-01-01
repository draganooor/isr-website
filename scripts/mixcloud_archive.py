"""Show archive (paid add-on): residents who pay the add-on on Patreon get their past shows as players on their resident page.
Runs inside the calendar sync loop (every 5 minutes, see sync_calendar.py).

This is separate from ISR's public Mixcloud channel: residents still decide themselves, with ISR's upload form, whether a show
appears publicly on the channel, and nothing here changes that. Mixcloud is only the storage here (it holds the music licences):
shows of add-on residents are uploaded *unlisted*, so they never appear on the channel, followers get no notice, and only the
player on the resident page plays them.

1. Mixcloud access: a personal access token of ISR's Mixcloud account ("Read and write", made on mixcloud.com/developers),
   kept as the repository secret MIXCLOUD_TOKEN. The admin page shows the connection state (config/mixcloud).
   Who has the archive: residents with the paid add-on ("archive": true in residents.json, set by the Patreon sync), and
   during the free month (FREE_MONTHS from the launch date on the admin page, config/mixcloud "launch"; already before it)
   every paying resident alike, also those without a page yet (private/paying, see patreon_logins.py), with their
   SHOWS latest shows (the add-on too). Old shows in Drive are found by the e-mail and DJ name in the sheet, see owner().
2. Shows of residents with the archive that really aired (heard on Radio King: airedAt, show_aired.py; or marked
   "Programmiert" on the admin page, status "done") and copied to Google Drive (archive_drive.py), are uploaded unlisted
   once their air time is over. At most one upload per run. A show the resident already put publicly on the channel (same title and DJ) is
   only linked, not uploaded again. config/mixcloud "from" (admin page, optional): shows that aired earlier are left out.
   Shows from before the website's resident upload (ISR's old upload form) are taken straight from the Drive folder
   "RE MP3 File". The old form named the files "<file name> - <name of the Google account>.mp3", which is often not the DJ
   name, so the sheet says whose show it is; "archiveDrive": ["Name as in the file names"] on a resident in residents.json
   is only needed where neither e-mail nor DJ name fits. Those are kept in Firestore "archiveDrive" (one document per Drive file).
   PayPal subscribers of the show archive (private/archivePaid, see paypal_archive.py) get ALL their shows.
   "archiveLast": N on a resident in residents.json (set by hand, e.g. for a test) limits the archive to their N latest shows.
3. public/archive (readable by everyone) lists the shows of each resident with the add-on; the resident page shows them.
4. Public channel (Dragan, 08.12.2026; switched off 10.12.2026, AUTO_PUBLIC): every aired show from the website's resident upload of a PAYING resident goes
   publicly on ISR's Mixcloud channel, for everyone, no opt-out: name "DJ name - show title", the description the DJ
   filled in (starts as a copy of the caption), the genre as tags. Only shows that aired on or after config/mixcloud
   "publicFrom" (else the launch date) count; with neither date set nothing is published. Such a show is linked to the
   archive like any other, so it is never uploaded twice.
5. Membership coupled (Dragan, 08.12.2026): nothing is ever deleted. When a resident stops paying (membership ended or
   payment declined, see private/paying), their public uploads are set to unlisted; when they pay again, public again
   (visibility())."""
import datetime as dt, json, os, re, tempfile, unicodedata
from zoneinfo import ZoneInfo
import requests
import archive_drive

TZ = ZoneInfo("Europe/Madrid")
NEXT_MONTH_FROM = "2026-12-19T07:00:00Z"  # prize-wheel wins from then on count from the month after the win (Dragan 19.12.2026)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MC_API = os.environ.get("MIXCLOUD_API", "https://api.mixcloud.com")
MC_UPLOAD = os.environ.get("MIXCLOUD_UPLOAD", "https://upload-api.mixcloud.com/")
RESIDENTS_URL = os.environ.get("RESIDENTS_URL", "https://raw.githubusercontent.com/draganooor/isr-website/main/residents.json")
SHOW_HOURS = 3      # an upload waits until this long after the show started
PUBLIC_WAIT = 4     # days an archive upload waits for the public one the DJ asked for
MAX_TRIES = 3       # failed uploads of one show before it is left alone (shown on the admin page)
TRIES_ROUND = 4     # raise to give every show that was given up a fresh MAX_TRIES (after a fix)
UPLOADS_PER_RUN = 1  # uploads per 5-minute run (gently: at most 12 an hour, and Mixcloud's own limit on top)
SHOWS = 3           # latest shows per resident, for everyone alike (free month and add-on; "archiveLast" can only lower it)
CLEANUP_ROUND = 1   # one-time cleanup (Dragan, 07.12.): unlisted archive uploads older than each resident's SHOWS latest are
                    # deleted from Mixcloud; raise to run it again
DELETES_PER_RUN = 5
FREE_MONTHS = 1     # free month: from the launch date on the admin page (config/mixcloud "launch")
DRIVE_MINUTES = 60  # how long the list of files in the Drive folder is reused
KEEP = 300          # shows listed per resident
CHANNEL_MINUTES = 30  # how long the list of shows on ISR's channel is reused
LIMIT_NOTE = "Mixcloud-Upload-Limit"  # start of the admin card note while Mixcloud makes us wait (not an error)
_cache = {"t": None, "user": None, "shows": {}}
_drive = {"t": None, "files": []}
_covers = {"t": None, "map": {}}
_mails = {"t": None, "map": {}}
# Dragan, 10.12.2026: automatic uploads are for the show archive only and stay unlisted; a resident who wants a show
# publicly on the channel asks for it in the resident area (archive_drive.publish → ISR's uploader), as with the old form
AUTO_PUBLIC = False
MIN_BYTES = 5_000_000  # smaller MP3s in the Drive folder are no shows (10 minutes at 128 kbps are 9.6 MB)
VIS_EDITS_PER_RUN = 4  # public/unlisted switches per run (membership ended or back), gently because of Mixcloud's limits
MIN_PAYING = 50       # safety: with fewer paying residents in private/paying the list is taken as broken, nothing is hidden
COVER_EDITS_PER_RUN = 3  # uploads that get their show cover afterwards (shows uploaded before covers were sent)


def key(x):
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", x)


def mcslug(x):
    """The address Mixcloud makes from a show name ("Episode 11 (Afro) - Ben" -> "episode-11-afro-ben")."""
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", x).strip("-")


def ratelimit(msg):
    """Seconds Mixcloud asks us to wait when the answer is its upload limit (any status code), else None."""
    if "ratelimit" not in key(msg):
        return None
    m = re.search(r"retry_after\D{0,5}(\d+)", msg)
    return int(m.group(1)) if m else 15 * 60


def stamp(t):
    return t.astimezone(dt.timezone.utc).isoformat(timespec="seconds")


def nkey(x):  # same as sync_patreon.nkey (name keys in private/paying)
    return djkey(x)


def mcname(sh):
    """The show's name on Mixcloud: "DJ name - show title" (as ISR's other Mixcloud uploads), both as the DJ wrote them."""
    return f"{(sh.get('name') or '').strip()} - {(sh.get('title') or 'Show').strip()}".strip(" -")[:100]


def free_until(launch):
    """Last day of the free month: the launch date plus FREE_MONTHS months, minus a day (17.12. -> 16.01.)."""
    d = dt.date.fromisoformat(launch)
    y, m = divmod(d.month - 1 + FREE_MONTHS, 12)
    y, m = d.year + y, m + 1
    last = [31, 29 if y % 4 == 0 and (y % 100 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return dt.date(y, m, min(d.day, last)) - dt.timedelta(days=1)


def djkey(x):
    k = key(x)
    return re.sub(r"^dj", "", k) or k


def genres(sh):
    """Up to 5 genre tags from the show's genre field ("Afro House, Deep House")."""
    return [t.strip()[:50] for t in str(sh.get("genre") or "").split(",") if t.strip()][:5]


class Mixcloud(archive_drive.Archive):
    def connect(self):
        """ISR's Mixcloud personal access token (repository secret MIXCLOUD_TOKEN, "Read and write"); notes the channel name once."""
        tok = os.environ.get("MIXCLOUD_TOKEN", "").strip()
        if not tok:
            return None
        conf = self.get("config/mixcloud") or {}
        if conf.get("status") != "connected" or not conf.get("user"):
            me = requests.get(f"{MC_API}/me/", headers={"Authorization": "Bearer " + tok}, timeout=30)
            if not me.ok or not me.json().get("username"):
                self.patch("config/mixcloud", {"status": "error", "error": f"Mixcloud lehnt den Token ab ({me.status_code}). Bitte in GitHub einen neuen MIXCLOUD_TOKEN mit „Read and write“ hinterlegen."})
                return None
            self.patch("config/mixcloud", {"status": "connected", "error": "", "user": me.json()["username"]})
        return tok

    def channel(self, user):
        """All shows on ISR's channel: {normalized name: key} (read again at most every CHANNEL_MINUTES)."""
        now = dt.datetime.now(TZ)
        if _cache["t"] and _cache["user"] == user and now - _cache["t"] < dt.timedelta(minutes=CHANNEL_MINUTES):
            return _cache["shows"]
        out, url, n = {}, f"{MC_API}/{user}/cloudcasts/", 0
        params = {"limit": 100}
        while url and n < 50:
            r = requests.get(url, params=params, timeout=30); r.raise_for_status(); params = None; n += 1
            j = r.json()
            for c in j.get("data", []):
                out[key(c.get("name"))] = c.get("key")
            url = (j.get("paging") or {}).get("next")
        _cache.update(t=now, user=user, shows=out)
        return out

    def earlier_upload(self, tok, user, name, since, used):
        """Retry safety: an earlier attempt of this show may have reached Mixcloud although we got no clear "done"
        (e.g. a timeout or an odd answer). Looks for that upload (same name, made after the attempt started, not
        used by another show) and returns its key, so the show is linked and not uploaded a second time."""
        if not user:
            return None
        base = mcslug(name)
        for slug in [base] + [f"{base}-{i}" for i in range(1, 10)]:
            try:
                r = requests.get(f"{MC_API}/{user}/{slug}/", headers={"Authorization": "Bearer " + tok}, timeout=30)
            except requests.RequestException:
                return None
            if r.status_code == 404:
                break  # Mixcloud numbers names in order, so there is nothing after a gap
            if not r.ok:
                return None
            j = r.json() if "json" in r.headers.get("content-type", "") or "javascript" in r.headers.get("content-type", "") else {}
            k, made = j.get("key"), j.get("created_time") or ""
            if k and k not in used and made:
                try:
                    if dt.datetime.fromisoformat(made.replace("Z", "+00:00")) >= since - dt.timedelta(minutes=2):
                        return k
                except ValueError:
                    pass
        return None

    def residents(self):
        try:
            r = requests.get(RESIDENTS_URL, timeout=30); r.raise_for_status(); res = r.json()
        except Exception:
            res = json.load(open(os.path.join(ROOT, "residents.json"), encoding="utf-8"))
        pub = self.get("public/residents") or {}
        try:
            over = json.loads(pub.get("data") or "{}")
        except ValueError:
            over = {}
        for r in res:
            r["links"] = {**(r.get("links") or {}), **((over.get(r["slug"]) or {}).get("links") or {})}
        out = {r["slug"]: r for r in res}
        # who has the archive ("on") and how many shows ("last"):
        # - the paid add-on ("archive": true from the Patreon sync, or "alwaysArchive")
        # - the free month: every paying resident alike, also those without a page yet (private/paying, see
        #   patreon_logins.py). Everyone gets their SHOWS latest shows. Runs until FREE_MONTHS after the launch date on the
        #   admin page; without a launch date it already runs (uploads start in the background before the launch).
        try:
            paying = json.loads((self.get("private/paying") or {}).get("data") or "{}")
        except ValueError:
            paying = {}
        launch = (self.get("config/mixcloud") or {}).get("launch") or ""
        try:
            free = not launch or dt.datetime.now(TZ).date() <= free_until(launch)
        except ValueError:
            free = True
        for slug, p in paying.items():
            if slug not in out:
                out[slug] = {"slug": slug, "name": p.get("n") or slug, "nopage": True}
            out[slug]["keys"] = p.get("k") or []
            out[slug]["paying"] = True
        # PayPal subscription of the show archive (paypal_archive.py, €10 a month): ALL shows (Dragan, 13.12.2026)
        try:
            paid = set(json.loads((self.get("private/archivePaid") or {}).get("data") or "[]"))
        except ValueError:
            paid = set()
        for slug in paid - set(out):  # no page and no longer a resident, but still a member of Stardust Agency (agency.py)
            out[slug] = {"slug": slug, "name": slug, "nopage": True}
        wheel = self.wheel_archive()  # won on the prize wheel: like the subscription (prize_wheel.py)
        for r in out.values():
            n = r.get("archiveLast") if isinstance(r.get("archiveLast"), int) and r["archiveLast"] > 0 else SHOWS
            # a wheel month only with an active residency (Dragan 19.12.2026)
            if r["slug"] in paid or (r["slug"] in wheel and r.get("paying")):
                r["on"], r["last"] = True, KEEP
            elif r.get("archive") or (free and r.get("paying")):
                r["on"], r["last"] = True, min(n, SHOWS)
            else:
                r["on"], r["last"] = False, 0
        self.free = free
        return out

    def wheel_archive(self, days=31):
        """Slugs with a "Free Show Archive month" from the prize wheel (spins/, prize "archive") running now. Won from
        19.12.2026 on: the whole calendar month after the win (Dragan: prizes only from the next month on); before that:
        the 31 days after the spin."""
        try:
            q = {"structuredQuery": {"from": [{"collectionId": "spins"}], "where": {"fieldFilter": {
                "field": {"fieldPath": "prize"}, "op": "EQUAL", "value": {"stringValue": "archive"}}}}}
            r = self.s.post(self.fs + ":runQuery", json=q, timeout=30); r.raise_for_status()
        except Exception as e:
            print("prize wheel archive wins not readable:", e); return set()
        since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%S")
        this_month = dt.datetime.now(TZ).strftime("%Y-%m")
        out = set()
        for d in r.json():
            f = (d.get("document") or {}).get("fields") or {}
            at = (f.get("spunAt") or {}).get("timestampValue") or ""
            if not ((f.get("spun") or {}).get("booleanValue") and not (f.get("test") or {}).get("booleanValue")
                    and (f.get("slug") or {}).get("stringValue")):
                continue
            if at >= NEXT_MONTH_FROM:
                y, m = int(at[:4]), int(at[5:7])
                if this_month == (f"{y + 1}-01" if m == 12 else f"{y}-{m + 1:02d}"):
                    out.add(f["slug"]["stringValue"])
            elif at >= since:
                out.add(f["slug"]["stringValue"])
        return out

    def upload(self, tok, sh, res):
        """Downloads the show from Drive and uploads it to Mixcloud; returns the Mixcloud key. Public shows (see
        run()) go on the channel with the DJ's own description and genre tags, the others unlisted."""
        name = mcname(sh)
        if sh.get("_public"):
            data = {"name": name, "description": (sh.get("description") or sh.get("caption") or "")[:1000]}
            for i, t in enumerate(genres(sh)):
                data[f"tags-{i}-tag"] = t
        else:
            day = sh.get("airDate") or ""
            when = dt.date.fromisoformat(day).strftime("%-d %B %Y") if day else ""
            desc = f"{sh.get('name') or ''} on Ibiza Stardust Radio" + (f", {when}" if when else "") + "."
            if sh.get("caption"):
                desc += "\n\n" + sh["caption"]
            # unlisted: not on ISR's channel, no notice to followers; only the player on the resident page plays it
            data = {"name": name, "description": desc[:1000], "unlisted": "1"}
        pic = self.picture(sh, res)
        src = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{sh['driveId']}", params={"alt": "media", "supportsAllDrives": "true"},
                         stream=True, timeout=120)
        src.raise_for_status()
        with tempfile.TemporaryFile() as f:
            for part in src.iter_content(1024 * 1024):
                f.write(part)
            f.seek(0)
            files = {"mp3": (archive_drive.slug(name) + ".mp3", f, "audio/mpeg")}
            if pic:
                files["picture"] = pic
            up = requests.post(MC_UPLOAD, headers={"Authorization": "Bearer " + tok}, data=data, files=files, timeout=1800)
        try:
            j = up.json()
        except ValueError:
            j = None
        if not up.ok or not isinstance(j, dict) or not (j.get("result") or {}).get("success"):
            # the whole answer, also when it is empty JSON or an HTML page, so the admin page says why
            body = json.dumps(j) if isinstance(j, dict) and j else " ".join((up.text or "").split())
            ctype = up.headers.get("content-type", "?").split(";")[0]
            raise RuntimeError(f"Mixcloud upload {up.status_code} ({ctype}): {body[:300] or 'leere Antwort'}")
        return j["result"].get("key") or "-"  # "-": uploaded, key unknown (never uploaded again, not listed)

    def sheet(self):
        """{Drive id of a show's MP3: {"dj", "title", "day", "time", "cover", "mail", "site"}} from the sheet "4. Resident Upload", the row
        the old form and archive_drive.py wrote for each show: B DJ name, D name of the mix, E broadcasting day (dd.mm.yyyy),
        F broadcasting time, G MP3 link, H cover link, I e-mail; L/M caption and status, only filled in for uploads from
        Mission Control ("site"). Read again at most every DRIVE_MINUTES."""
        now = dt.datetime.now(TZ)
        if _covers["t"] and now - _covers["t"] < dt.timedelta(minutes=DRIVE_MINUTES):
            return _covers["map"]
        conf = self.get("config/drive") or {}
        sheet, tab = conf.get("sheetId") or archive_drive.SHEET_ID, "'" + (conf.get("sheetTab") or archive_drive.SHEET_TAB) + "'"
        out = {}
        try:
            r = self.g.get(f"{archive_drive.SHEETS}/v4/spreadsheets/{sheet}/values/{tab}!A:M", timeout=60); r.raise_for_status()
            fid = lambda x: (re.search(r"(?:id=|/d/)([\w-]{20,})", x or "") or [None, None])[1]
            for row in r.json().get("values", []):
                row = (row + [""] * 13)[:13]
                mp3 = fid(row[6])
                if not mp3:
                    continue
                m = re.match(r"^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})", row[4])
                day = f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}" if m else ""
                t = re.match(r"^\s*(\d{1,2}):(\d{2})", row[5])
                out[mp3] = {"dj": row[1].strip(), "title": row[3].strip(), "day": day,
                            "time": f"{int(t.group(1)):02d}:{t.group(2)}" if t else "", "cover": fid(row[7]) or "",
                            "mail": row[8].strip().lower(), "site": bool(row[11].strip() or row[12].strip())}
        except Exception as e:
            print("mixcloud: the sheet is not readable:", e)
            return _covers["map"]
        _covers.update(t=now, map=out)
        return out

    def covers(self):
        """{Drive id of a show's MP3: Drive id of its cover} (from sheet())."""
        return {k: v["cover"] for k, v in self.sheet().items() if v.get("cover")}

    @staticmethod
    def usable(name, data, mime):
        """A cover as Mixcloud takes it: JPEG and PNG stay as they are, others (HEIC from iPhones, WebP) become a JPEG.
        Raises when the file is no readable picture; then the photo of the resident page is taken."""
        import io
        from PIL import Image, ImageOps
        img = Image.open(io.BytesIO(data)); img.load()
        if img.format in ("JPEG", "PNG"):
            return name, data, "image/" + img.format.lower()
        buf = io.BytesIO(); ImageOps.exif_transpose(img).convert("RGB").save(buf, "JPEG", quality=92)
        return os.path.splitext(name)[0] + ".jpg", buf.getvalue(), "image/jpeg"

    def picture(self, sh, res):
        """The show's own cover (the image uploaded with it, see covers()), else the photo of the resident page:
        (file name, bytes, type) for Mixcloud's "picture", or None."""
        cid = self.covers().get(sh.get("driveId") or "")
        if cid:
            try:
                m = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{cid}", params={"fields": "name,mimeType,size", "supportsAllDrives": "true"}, timeout=30)
                m.raise_for_status(); m = m.json()
                if m.get("mimeType", "").startswith("image/") and int(m.get("size") or 0) <= 10 * 1024 * 1024:
                    b = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{cid}", params={"alt": "media", "supportsAllDrives": "true"}, timeout=60)
                    b.raise_for_status()
                    return self.usable(m.get("name") or "cover.jpg", b.content, m["mimeType"])
            except Exception as e:
                print(f"mixcloud: cover of {sh.get('title')} not readable: {e}")
        r = res.get(sh.get("slug")) or {}
        photo = os.path.join(ROOT, r.get("photo") or "") if r.get("photo") else ""
        if photo and os.path.isfile(photo):
            return (os.path.basename(photo), open(photo, "rb").read(), "image/jpeg")
        return None

    def recover(self, tok, conf, res, ok, done):
        """Shows uploaded earlier get fixed on Mixcloud afterwards (Mixcloud's edit API), COVER_EDITS_PER_RUN per run:
        their own show cover (mixcloudCover) and the name "DJ name - show title" (mixcloudName). Nothing is deleted."""
        try:
            if dt.datetime.fromisoformat(conf.get("editWait") or "") > dt.datetime.now(TZ):
                return
        except ValueError:
            pass
        n, public = 0, None
        for sid, sh in done:
            k = str(sh.get("mixcloudKey") or "")
            if n >= COVER_EDITS_PER_RUN:
                break
            if sid not in ok or not k.startswith("/"):
                continue
            cover = self.covers().get(sh.get("driveId") or "")
            # "failed" = an earlier cover edit without a name (Mixcloud refused those): one more try, then "failed2"
            need_pic = bool(cover) and sh.get("mixcloudCover") in (None, "", "failed")
            need_name = sh.get("mixcloudName") != mcname(sh)
            if not need_pic and not need_name:
                continue
            if public is None:
                public = set(self.channel(conf.get("user") or "").values())
            if k in public or not self.ours(tok, k, sh):  # never edit a DJ's own (public) upload
                self.patch(sid, {"mixcloudCover": "not ours", "mixcloudName": mcname(sh)})
                sh.update(mixcloudCover="not ours", mixcloudName=mcname(sh)); continue
            files = {}
            if need_pic:
                pic = self.picture(sh, res)
                if pic:
                    files["picture"] = pic
            if not files and not need_name:
                self.patch(sid, {"mixcloudCover": "none"}); sh["mixcloudCover"] = "none"; continue
            r = requests.post(f"{MC_API}/upload/{k.strip('/')}/edit/", headers={"Authorization": "Bearer " + tok},
                              data={"name": mcname(sh)}, files=files or None, timeout=120)  # always with the name
            secs = ratelimit(r.text) if r.status_code == 403 else None
            if secs is not None:
                self.patch("config/mixcloud", {"editWait": stamp(dt.datetime.now(TZ) + dt.timedelta(seconds=secs + 60))})
                print(f"mixcloud: edit limit reached, waiting {secs}s")
                return
            n += 1
            if r.ok:
                upd = {}
                if need_name:
                    upd["mixcloudName"] = mcname(sh)
                if need_pic:
                    upd["mixcloudCover"] = cover
                try:
                    nk = ((r.json() or {}).get("result") or {}).get("key")
                except ValueError:
                    nk = None
                if nk and str(nk).startswith("/") and nk != k:
                    upd["mixcloudKey"] = nk  # in case Mixcloud gave the show a new address with its new name
                self.patch(sid, upd); sh.update(upd)
                print(f"mixcloud: fixed {mcname(sh)} ({sh.get('slug')}){' name' if need_name else ''}{' cover' if need_pic else ''}")
            else:
                print(f"mixcloud: fixing {k} failed: {r.status_code} " + r.text[:1500].replace("{", "(").replace("}", ")"))
                was = sh.get("mixcloudCover")
                upd = {"mixcloudCover": ("failed2" if was == "failed" else "failed") if need_pic else (was or "failed"),
                       "mixcloudName": mcname(sh)}
                self.patch(sid, upd); sh.update(upd)

    def drive_files(self):
        """All mp3 files in the Drive folder of the old upload form (read again at most every DRIVE_MINUTES)."""
        now = dt.datetime.now(TZ)
        if _drive["t"] and now - _drive["t"] < dt.timedelta(minutes=DRIVE_MINUTES):
            return _drive["files"]
        folder = (self.get("config/drive") or {}).get("mp3Folder") or archive_drive.MP3_FOLDER
        out, token = [], None
        for _ in range(100):
            j = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files", params={
                "q": f"'{folder}' in parents and trashed = false", "pageSize": 1000, "fields": "nextPageToken,files(id,name,createdTime,size)",
                "supportsAllDrives": "true", "includeItemsFromAllDrives": "true", **({"pageToken": token} if token else {})}, timeout=60)
            j.raise_for_status(); j = j.json()
            # a file of a few KB is a broken upload: never listed, and never in the place of the good file the DJ sent later
            out += [f for f in j.get("files", []) if f["name"].lower().endswith(".mp3") and int(f.get("size") or MIN_BYTES) >= MIN_BYTES]
            token = j.get("nextPageToken")
            if not token:
                break
        _drive.update(t=now, files=out)
        return out

    def site_shows(self):
        """Shows uploaded in Mission Control that aired: {id: show}. Aired = heard on Radio King (airedAt, show_aired.py; day
        and time are then the real ones, not what the DJ typed) or marked "Programmiert" by ISR (status "done")."""
        q = {"structuredQuery": {"from": [{"collectionId": "shows"}], "where": {"fieldFilter": {
            "field": {"fieldPath": "airedAt"}, "op": "GREATER_THAN", "value": {"timestampValue": "2026-01-01T00:00:00Z"}}}}}
        r = self.s.post(self.fs + ":runQuery", json=q, timeout=30); r.raise_for_status()
        out = {i: x for i, x in self.query("shows", "status", "done")}
        for d in r.json():
            if d.get("document"):
                out[d["document"]["name"].rsplit("/", 1)[1]] = {k: archive_drive._val(v) for k, v in d["document"].get("fields", {}).items()}
        for sh in out.values():
            if sh.get("airedAt"):
                # a show starts up to a minute before or after the full hour
                at = (dt.datetime.fromisoformat(sh["airedAt"].replace("Z", "+00:00")) + dt.timedelta(minutes=5)).astimezone(TZ)
                sh.update(typedAt=(sh.get("airDate"), sh.get("airTime")), airDate=at.date().isoformat(), airTime=f"{at:%H}:00" if at.minute < 10 else f"{at:%H:%M}")
        return out

    def mails(self):
        """{login e-mail: slugs} of Mission Control (access/), read again at most every DRIVE_MINUTES."""
        now = dt.datetime.now(TZ)
        if _mails["t"] and now - _mails["t"] < dt.timedelta(minutes=DRIVE_MINUTES):
            return _mails["map"]
        out, token = {}, None
        for _ in range(100):
            r = self.s.get(f"{self.fs}/access", params={"pageSize": 300, "mask.fieldPaths": ["email", "slug", "role"],
                                                        **({"pageToken": token} if token else {})}, timeout=30)
            r.raise_for_status(); j = r.json()
            for d in j.get("documents", []):
                a = {k: archive_drive._val(v) for k, v in d.get("fields", {}).items()}
                if a.get("email") and a.get("slug") and a.get("role") not in ("guest", "preview"):
                    out.setdefault(a["email"].strip().lower(), set()).add(a["slug"])
            token = j.get("nextPageToken")
            if not token:
                break
        _mails.update(t=now, map=out)
        return out

    @staticmethod
    def owner(f, info, mails, names):
        """The resident a file of the old upload form belongs to, or None: by the e-mail in the form, else the DJ name in the
        form, else the name at the end of the file name (the DJ's Google account). A name that fits two residents doesn't count."""
        tail = f["name"][:-4].rsplit(" - ", 1)[1] if " - " in f["name"] else ""
        for slugs in (mails.get(info.get("mail") or ""), names.get(nkey(info.get("dj"))), names.get(nkey(tail)),
                      names.get(re.sub(r"dj$", "", nkey(info.get("dj"))))):  # "Sabsonic DJ" is DJ SABsonic
            if slugs and len(slugs) == 1:
                return next(iter(slugs))
        return None

    def same_show(self, sh, site):
        """The aired Mission Control upload that is the same show as sh from the old form, or None: some DJs sent a show with
        both (same title less than a week apart), or replaced the form's mix by a new one for the same air time."""
        for sid, x in site.items():
            if x.get("slug") != sh["slug"]:
                continue
            days = abs((dt.date.fromisoformat(x["airDate"]) - dt.date.fromisoformat(sh["airDate"])).days) if x.get("airDate") else 99
            if (key(x.get("title")) == key(sh["title"]) and days < 7
                    or (sh["airDate"], sh["airTime"]) in ((x.get("airDate"), x.get("airTime")), x.get("typedAt"))):
                return sid, x
        return None

    def drive_shows(self, res, site):
        """Aired shows of the old upload form in the Drive folder, of residents with the archive: [(path, show)]. Whose show
        it is: owner(). Uploads from Mission Control lie in the same folder; they come from site_shows() instead."""
        want = {slug: r for slug, r in res.items() if r.get("on")}
        if not want:
            return []
        if not self.g.headers.get("Authorization") and not archive_drive.Archive.connect(self):
            return []
        names = {}
        for slug, r in want.items():
            for k in set([nkey(n) for n in [r.get("name")]] + list(r.get("keys") or [])):
                if len(k) >= 3:
                    names.setdefault(k, set()).add(slug)
            for k in {nkey(n) for n in r.get("archiveDrive") or []}:  # set by hand: any length ("DJ BK")
                if k:
                    names.setdefault(k, set()).add(slug)
        have = {i: x for i, x in self.query("archiveDrive", "status", "done")}
        rows, by = self.sheet(), {}
        if not rows:  # without it most shows have no owner, and the lists on the resident pages would shrink
            raise RuntimeError("Sheet „4. Resident Upload“ gerade nicht lesbar, nächster Versuch in 5 Minuten")
        mails = {m: {x for x in slugs if x in want} for m, slugs in self.mails().items()}
        now = dt.datetime.now(TZ)
        for f in self.drive_files():
            info = rows.get(f["id"]) or {}
            if info.get("site") or re.match(r"\d{4}-\d{2}-\d{2}_\d{4}_", f["name"]):  # Mission Control (archive_drive.py)
                continue
            slug = self.owner(f, info, mails, names)
            if slug:
                by.setdefault(slug, []).append((f, info))
        out = []
        for slug, files in by.items():
            r = want[slug]
            shows = []
            for f, info in files:
                # title, DJ name and air date as the DJ wrote them in the form (sheet), else from the file name
                nm = f["name"][:-4].rsplit(" - ", 1)
                title = info.get("title") or re.sub(r"\s*\(online-audio-converter\.com\)|\s+wav\b", "", nm[0]).strip(" -")
                fresh = {"slug": slug, "name": info.get("dj") or r.get("name") or nm[-1].strip(), "title": title or "Show",
                         "airDate": info.get("day") or f["createdTime"][:10], "airTime": info.get("time") or "00:00"}
                air = archive_drive.air_start(fresh)
                if air and air + dt.timedelta(hours=SHOW_HOURS) <= now:  # shows still to come don't take the place of aired ones
                    shows.append((f, fresh))
            shows.sort(key=lambda x: (x[1]["airDate"], x[1]["airTime"], x[0]["createdTime"]), reverse=True)
            # the same show sent more than once (same title less than a week apart): only one counts, the one on Mixcloud if any
            on_mc = lambda f: str((have.get(f["id"]) or {}).get("mixcloudKey") or "").startswith("/")
            groups = []
            for f, fresh in shows:
                day = dt.date.fromisoformat(fresh["airDate"])
                g = next((g for g in groups if g[0] == key(fresh["title"]) and (g[1] - day).days < 7), None)
                if g:
                    g[2].append((f, fresh))
                else:
                    groups.append((key(fresh["title"]), day, [(f, fresh)]))
            shows = [next((x for x in g[2] if on_mc(x[0])), g[2][0]) for g in groups]
            n = 0
            for f, fresh in shows:
                sh = have.get(f["id"])
                if n >= r["last"] and not on_mc(f):
                    continue  # older ones only when they are on Mixcloud already: they stay listed until the newer ones are too
                twin = self.same_show(fresh, site)
                if twin:
                    sid, x = twin
                    if sh and str(sh.get("mixcloudKey") or "").startswith("/") and not x.get("mixcloudKey") and key(x.get("title")) == key(fresh["title"]):
                        hand = {k: sh[k] for k in ("mixcloudKey", "mixcloudCover", "mixcloudName") if sh.get(k)}
                        self.patch(f"shows/{sid}", hand); x.update(hand)  # already on Mixcloud: not uploaded a second time
                    continue
                n += 1
                if not sh:
                    sh = {"status": "done", "driveId": f["id"], **fresh}
                    self.patch(f"archiveDrive/{f['id']}", sh)
                elif any(sh.get(k) != v for k, v in fresh.items()):
                    self.patch(f"archiveDrive/{f['id']}", fresh); sh.update(fresh)
                out.append((f"archiveDrive/{f['id']}", sh))
        return out

    def latest(self, done, res):
        """Ids of the shows that count for the archive: all, or a resident's archiveLast latest ones."""
        by = {}
        for sid, sh in done:
            by.setdefault(sh.get("slug"), []).append((sh.get("airDate") or "", sh.get("airTime") or "", sid))
        ok = set()
        for slug, l in by.items():
            l.sort(reverse=True)
            ok |= {x[2] for x in l[:(res.get(slug) or {}).get("last") or 0]}
        return ok

    def run(self):
        tok = self.connect()
        if not tok:
            return "mixcloud: not connected"
        conf = self.get("config/mixcloud") or {}
        res = self.residents()
        now = dt.datetime.now(TZ)
        start = conf.get("from") or ""
        todo, channel, uploaded, linked = [], None, 0, 0
        site = self.site_shows()
        old = self.drive_shows(res, site)  # first: may hand a Mixcloud upload over to site
        done = [(f"shows/{i}", x) for i, x in site.items()] + old
        ok = self.latest(done, res)
        pub_from = conf.get("publicFrom") or conf.get("launch") or ""
        for sid, sh in done:
            if sh.get("mixcloudKey") or sh.get("mixcloudSkip") or not sh.get("airDate") or not sh.get("slug"):
                continue
            # public channel: every aired website upload of a paying resident from pub_from on (see 4. above)
            sh["_public"] = bool(AUTO_PUBLIC and pub_from and sid.startswith("shows/") and sh["airDate"] >= pub_from
                                 and (res.get(sh["slug"]) or {}).get("paying"))
            if not sh["_public"]:
                if sid not in ok:
                    continue
                if not (res.get(sh["slug"]) or {}).get("on") or sh["airDate"] < start:
                    continue  # only residents with the archive (add-on or free month)
            try:
                air = dt.datetime.fromisoformat(f"{sh['airDate']}T{sh.get('airTime') or '00:00'}").replace(tzinfo=TZ)
            except ValueError:
                continue
            if air + dt.timedelta(hours=SHOW_HOURS) > now:
                continue
            # the DJ ticked "Mixcloud" in the show upload: the public upload comes by itself (archive_drive.from_shows) and
            # is linked here, so don't make a second, unlisted one unless that one doesn't arrive
            if (sh.get("pub") or {}).get("mixcloud") and air + dt.timedelta(days=PUBLIC_WAIT) > now:
                continue
            todo.append((air, sid, sh))
        # every resident's latest show first, then everyone's second latest, and so on, so all pages fill up alike
        todo.sort(key=lambda x: x[0], reverse=True)
        rank, seen = {}, {}
        for air, sid, sh in todo:
            rank[sid] = seen[sh.get("slug")] = seen.get(sh.get("slug"), -1) + 1
        todo.sort(key=lambda x: (rank[x[1]], -x[0].timestamp()))
        used = {str(x.get("mixcloudKey")) for _, x in done if x.get("mixcloudKey")}
        try:  # Mixcloud's upload limit: no upload until the time it named (see below)
            wait = dt.datetime.fromisoformat(conf.get("waitUntil") or "")
        except ValueError:
            wait = None
        waiting = bool(wait and wait > now)
        for air, sid, sh in todo:
            if channel is None:
                channel = self.channel(conf.get("user") or "")
            nm, dj, ti = key(f"{sh.get('title')} - {sh.get('name')}"), djkey(sh.get("name")), key(sh.get("title"))
            # a show already linked to another show of ours is not a match: DJs often reuse a title (weekly shows,
            # "Episode 39" twice), and each show must get its own player, never the one of an earlier show
            hit = channel.get(nm) if channel.get(nm) not in used else None
            hit = hit or next((k for n, k in channel.items() if ti and dj and ti in n and dj in n and k not in used), None)
            if hit:
                self.patch(sid, {"mixcloudKey": hit, **({"mixcloudPublic": True} if sh.get("_public") else {})}); linked += 1; used.add(hit)
                continue
            if not sh.get("driveId"):
                continue
            if int(sh.get("mixcloudRound") or 1) < TRIES_ROUND:
                sh["mixcloudTries"] = 0
            if waiting or uploaded >= UPLOADS_PER_RUN or int(sh.get("mixcloudTries") or 0) >= MAX_TRIES:
                continue
            name = mcname(sh)
            try:
                since = dt.datetime.fromisoformat(sh.get("mixcloudAttempt") or "")
            except ValueError:
                since = None
            if since:  # tried before: did that attempt reach Mixcloud after all? then link it, never upload twice
                k = self.earlier_upload(tok, conf.get("user") or "", name, since, used)
                if k:
                    self.patch(sid, {"mixcloudKey": k, "mixcloudError": ""}); linked += 1
                    used.add(k); channel[nm] = k; sh["mixcloudKey"] = k
                    print(f"mixcloud: {sh.get('title')} ({sh.get('slug')}) was already on Mixcloud from an earlier try -> {k}")
                    continue
            if not self.g.headers.get("Authorization") and not archive_drive.Archive.connect(self):
                return "mixcloud: Google Drive not connected, nothing to upload from"
            self.patch(sid, {"mixcloudAttempt": stamp(dt.datetime.now(TZ))})
            try:
                k = self.upload(tok, sh, res)
                self.patch(sid, {"mixcloudKey": k, "mixcloudError": "", "mixcloudCover": self.covers().get(sh.get("driveId") or "") or "photo",
                                 **({"mixcloudPublic": True} if sh.get("_public") else {})}); uploaded += 1
                sh["mixcloudCover"] = "1"
                used.add(k); channel[nm] = k
                sh["mixcloudKey"] = k
                print(f"mixcloud: uploaded {sh.get('title')} ({sh.get('slug')}) -> {k}")
                err = (self.get("config/mixcloud") or {}).get("error") or ""
                if err.startswith(("Upload von", LIMIT_NOTE)):
                    self.patch("config/mixcloud", {"error": ""})  # an old upload problem is over
                self.publish(res, ok, done)  # shows up on the resident page right away
            except Exception as e:
                msg = str(e) + (" " + e.response.text[:200] if getattr(e, "response", None) is not None else "")
                secs = ratelimit(msg)
                if secs is not None:  # Mixcloud's upload limit (403 RateLimitException): wait as long as it says, not a failed try
                    until = dt.datetime.now(TZ) + dt.timedelta(seconds=secs + 60)
                    print(f"mixcloud: upload limit reached, no uploads until {until:%H:%M}: {msg[:200]}")
                    self.patch(sid, {"mixcloudError": ""})
                    self.patch("config/mixcloud", {"waitUntil": stamp(until), "error":
                               f"{LIMIT_NOTE} erreicht (kein Fehler): Mixcloud lässt gerade keine Uploads zu. Es geht automatisch weiter ab {until:%H:%M} Uhr (spanische Zeit)."})
                    waiting = True
                    continue
                tries = int(sh.get("mixcloudTries") or 0) + 1
                print(f"mixcloud: upload of {sh.get('title')} ({sh.get('slug')}) failed, try {tries}: {msg[:300]}")
                self.patch(sid, {"mixcloudTries": tries, "mixcloudRound": TRIES_ROUND, "mixcloudError": msg[:300]})
                self.patch("config/mixcloud", {"error": f"Upload von „{sh.get('title')}“ ({sh.get('name')}) klappt nicht{' (aufgegeben)' if tries >= MAX_TRIES else ''}: {msg[:300]}"})
                uploaded += 1  # counts as an attempt, also when it failed
        listed = self.publish(res, ok, done)
        self.cleanup(tok, conf, res, ok, done)
        vis = self.visibility(tok, conf, res, done)
        self.recover(tok, conf, res, ok, done)
        flagged = sum(1 for r in res.values() if r.get("archive"))
        on = sum(1 for r in res.values() if r.get("on"))
        return f"mixcloud: residents with archive {on} (add-on {flagged}, free month {'on' if self.free else 'over'}), shows to do {len(todo)}, upload attempts {uploaded}, linked {linked}, archive lists {listed}, {vis}"

    def visibility(self, tok, conf, res, done):
        """Membership coupled (see 5. above): public uploads of residents who no longer pay are set to unlisted, and back
        to public when they pay again. Never deletes. "mixcloudHidden" on the show notes the current state."""
        paying = {slug for slug, r in res.items() if r.get("paying")}
        if len(paying) < MIN_PAYING:
            return f"visibility: skipped (only {len(paying)} paying residents found)"
        try:
            if dt.datetime.fromisoformat(conf.get("editWait") or "") > dt.datetime.now(TZ):
                return "visibility: waiting for Mixcloud's edit limit"
        except ValueError:
            pass
        edits, hidden, shown = 0, 0, 0
        for sid, sh in done:
            k = sh.get("mixcloudKey")
            if not sh.get("mixcloudPublic") or not k or k == "-" or not sh.get("slug"):
                continue
            hide = sh["slug"] not in paying
            if bool(sh.get("mixcloudHidden")) == hide:
                continue
            if edits >= VIS_EDITS_PER_RUN:
                break
            edits += 1
            try:
                r = requests.post(f"{MC_API}/upload/{k.strip('/')}/edit/", headers={"Authorization": "Bearer " + tok},
                                  data={"unlisted" if hide else "publish": "1"}, timeout=60)
                body = r.text or ""
                secs = ratelimit(body)
                if secs is not None:
                    self.patch("config/mixcloud", {"editWait": stamp(dt.datetime.now(TZ) + dt.timedelta(seconds=secs + 60))})
                    print(f"mixcloud: edit limit reached while switching visibility, waiting {secs}s")
                    break
                r.raise_for_status()
                self.patch(sid, {"mixcloudHidden": hide})
                hidden += hide; shown += not hide
                print(f"mixcloud: {sh.get('title')} ({sh['slug']}) {'unlisted (no longer paying)' if hide else 'public again (paying again)'}")
            except Exception as e:
                print(f"mixcloud: visibility switch of {sh.get('title')} ({sh['slug']}) failed: {e}")
        return f"visibility: hidden {hidden}, public again {shown}"

    def ours(self, tok, k, sh):
        """Safety check before a delete: the upload must be one the show archive made (its description starts the way
        upload() writes it) and must not be public (if Mixcloud says so)."""
        try:
            r = requests.get(f"{MC_API}{k}", headers={"Authorization": "Bearer " + tok}, timeout=30)
            j = r.json() if r.ok else {}
        except (requests.RequestException, ValueError):
            return False
        for f in ("unlisted", "is_unlisted"):
            if f in j and not j[f]:
                return False
        first = str(j.get("description") or "").split("\n", 1)[0]
        return bool(re.match(r"^.{0,120} on Ibiza Stardust Radio(, \d{1,2} \w+ \d{4})?\.$", first))

    def cleanup(self, tok, conf, res, ok, done):
        """One-time cleanup (CLEANUP_ROUND): deletes the unlisted archive uploads that are older than each resident's
        SHOWS latest shows. Never touches a show that is on ISR's public channel, nor a recording that one of the latest
        shows still plays. A deleted show is uploaded again only if it ever counts among the latest shows again."""
        if int(conf.get("cleanup") or 0) >= CLEANUP_ROUND:
            return
        try:
            wait = dt.datetime.fromisoformat(conf.get("deleteWait") or "")
            if wait > dt.datetime.now(TZ):
                return
        except ValueError:
            pass
        public = set(self.channel(conf.get("user") or "").values())
        keep = {str(sh.get("mixcloudKey")) for sid, sh in done if sid in ok}
        # all shows in Firestore, also old Drive shows that no longer count among the latest
        every = {f"shows/{i}": x for i, x in self.site_shows().items()}
        every.update({f"archiveDrive/{i}": x for i, x in self.query("archiveDrive", "status", "done")})
        old = []
        for sid, sh in every.items():
            k = str(sh.get("mixcloudKey") or "")
            if sid not in ok and k.startswith("/") and k not in public and k not in keep and (res.get(sh.get("slug")) or {}).get("on"):
                old.append((sid, sh, k))
        gone, skip, finished = set(), set(), True
        for sid, sh, k in old:
            if k in skip:
                continue
            if k not in gone:
                if len(gone) >= DELETES_PER_RUN:
                    finished = False
                    break
                if not self.ours(tok, k, sh):
                    print(f"mixcloud: not deleting {k}: not an unlisted upload of the show archive")
                    skip.add(k); continue
                r = requests.delete(f"{MC_API}/upload/{k.strip('/')}/delete/", headers={"Authorization": "Bearer " + tok}, timeout=60)
                secs = ratelimit(r.text) if r.status_code == 403 else None
                if secs is not None:
                    self.patch("config/mixcloud", {"deleteWait": stamp(dt.datetime.now(TZ) + dt.timedelta(seconds=secs + 60))})
                    print(f"mixcloud: delete limit reached, waiting {secs}s")
                    return
                if not r.ok and r.status_code != 404:
                    print(f"mixcloud: deleting {k} failed: {r.status_code} {r.text[:200]}")
                    return
                gone.add(k)
            self.patch(sid, {"mixcloudKey": "", "mixcloudDeleted": k})
            print(f"mixcloud: deleted old archive upload {sh.get('title')} ({sh.get('slug')}) {k}")
        if finished:
            self.patch("config/mixcloud", {"cleanup": CLEANUP_ROUND})
            print(f"mixcloud: cleanup of old archive uploads done ({len(gone)} deleted in this run)")

    def publish(self, res, ok, done):
        """public/archive: {slug: [{k: Mixcloud key, t: title, d: air date}]} for residents with the add-on: their latest shows
        that are on Mixcloud. While newer ones still wait for their upload, older ones stay in the list."""
        lists = {}
        fresh = self.site_shows()
        fresh.update({f"archiveDrive/{i}": x for i, x in self.query("archiveDrive", "status", "done")})
        for sid, sh in ((p, fresh.get(p.replace("shows/", ""), fresh.get(p, x))) for p, x in done):
            r = res.get(sh.get("slug")) or {}
            if str(sh.get("mixcloudKey") or "").startswith("/") and r.get("on"):
                lists.setdefault(sh["slug"], []).append({"k": sh["mixcloudKey"], "t": sh.get("title") or "", "d": sh.get("airDate") or ""})
        for slug, l in lists.items():
            l.sort(key=lambda x: x["d"], reverse=True); del l[res[slug]["last"]:]
        data = json.dumps(lists, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        if (self.get("public/archive") or {}).get("data") != data:
            self.patch("public/archive", {"data": data})
        return len(lists)


def run(s, project):
    # a failure shows up on the admin page (Mixcloud card) instead of only in the job log
    m = Mixcloud(s, project)
    try:
        out = m.run()
    except Exception as e:
        msg = str(e)
        if getattr(e, "response", None) is not None:
            msg += " " + e.response.text[:200]
        try:
            m.patch("config/mixcloud", {"error": "Mixcloud-Fehler: " + msg[:400]})
        except Exception:
            pass
        raise
    if out != "mixcloud: not connected" and (m.get("config/mixcloud") or {}).get("error", "").startswith("Mixcloud-Fehler"):
        m.patch("config/mixcloud", {"error": ""})
    return out
