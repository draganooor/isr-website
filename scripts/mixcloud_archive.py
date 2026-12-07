"""Show archive (paid add-on): residents who pay the add-on on Patreon get their past shows as players on their resident page.
Runs inside the calendar sync loop (every 5 minutes, see sync_calendar.py).

This is separate from ISR's public Mixcloud channel: residents still decide themselves, with ISR's upload form, whether a show
appears publicly on the channel, and nothing here changes that. Mixcloud is only the storage here (it holds the music licences):
shows of add-on residents are uploaded *unlisted*, so they never appear on the channel, followers get no notice, and only the
player on the resident page plays them.

1. Mixcloud access: a personal access token of ISR's Mixcloud account ("Read and write", made on mixcloud.com/developers),
   kept as the repository secret MIXCLOUD_TOKEN. The admin page shows the connection state (config/mixcloud).
2. Shows of residents with "archive": true in residents.json (set by the Patreon sync), marked as aired on the admin page
   ("Programmiert", status "done") and copied to Google Drive (archive_drive.py), are uploaded unlisted once their air time
   is over. At most one upload per run. A show the resident already put publicly on the channel (same title and DJ) is
   only linked, not uploaded again. config/mixcloud "from" (admin page, optional): shows that aired earlier are left out.
   Shows from before the website's resident upload (ISR's old upload form) are taken straight from the Drive folder
   "RE MP3 File": "archiveDrive": ["Name as in the file names"] on a resident in residents.json; the old form named the files
   "<show title> - <name>.mp3". Those are kept in Firestore "archiveDrive" (one document per Drive file).
   "archiveLast": N on a resident in residents.json (set by hand, e.g. for a test) limits the archive to their N latest shows.
3. public/archive (readable by everyone) lists the shows of each resident with the add-on; the resident page shows them."""
import datetime as dt, json, os, re, tempfile, unicodedata
from zoneinfo import ZoneInfo
import requests
import archive_drive

TZ = ZoneInfo("Europe/Madrid")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MC_API = os.environ.get("MIXCLOUD_API", "https://api.mixcloud.com")
MC_UPLOAD = os.environ.get("MIXCLOUD_UPLOAD", "https://upload-api.mixcloud.com/")
RESIDENTS_URL = os.environ.get("RESIDENTS_URL", "https://raw.githubusercontent.com/draganooor/isr-website/main/residents.json")
SHOW_HOURS = 3      # an upload waits until this long after the show started
MAX_TRIES = 3       # failed uploads of one show before it is left alone (shown on the admin page)
TRIES_ROUND = 3     # raise to give every show that was given up a fresh MAX_TRIES (after a fix)
UPLOADS_PER_RUN = 3  # uploads per 5-minute run
KEEP = 300          # shows listed per resident
CHANNEL_MINUTES = 30  # how long the list of shows on ISR's channel is reused
LIMIT_NOTE = "Mixcloud-Upload-Limit"  # start of the admin card note while Mixcloud makes us wait (not an error)
_cache = {"t": None, "user": None, "shows": {}}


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


def djkey(x):
    k = key(x)
    return re.sub(r"^dj", "", k) or k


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
        return {r["slug"]: r for r in res}

    def upload(self, tok, sh, res):
        """Downloads the show from Drive and uploads it to Mixcloud; returns the Mixcloud key."""
        name = f"{(sh.get('title') or 'Show').strip()} - {(sh.get('name') or '').strip()}".strip(" -")[:100]
        day = sh.get("airDate") or ""
        when = dt.date.fromisoformat(day).strftime("%-d %B %Y") if day else ""
        desc = f"{sh.get('name') or ''} on Ibiza Stardust Radio" + (f", {when}" if when else "") + "."
        if sh.get("caption"):
            desc += "\n\n" + sh["caption"]
        # unlisted: not on ISR's channel, no notice to followers; only the player on the resident page plays it
        data = {"name": name, "description": desc[:1000], "unlisted": "1"}
        r = res.get(sh.get("slug")) or {}
        photo = os.path.join(ROOT, r.get("photo") or "") if r.get("photo") else ""
        src = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{sh['driveId']}", params={"alt": "media", "supportsAllDrives": "true"},
                         stream=True, timeout=120)
        src.raise_for_status()
        with tempfile.TemporaryFile() as f:
            for part in src.iter_content(1024 * 1024):
                f.write(part)
            f.seek(0)
            files = {"mp3": (archive_drive.slug(name) + ".mp3", f, "audio/mpeg")}
            pic = open(photo, "rb") if photo and os.path.isfile(photo) else None
            if pic:
                files["picture"] = (os.path.basename(photo), pic, "image/jpeg")
            try:
                up = requests.post(MC_UPLOAD, headers={"Authorization": "Bearer " + tok}, data=data, files=files, timeout=1800)
            finally:
                if pic:
                    pic.close()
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

    def drive_shows(self, res):
        """Shows of the old upload form in the Drive folder, for residents with "archiveDrive" names: [(path, show)]."""
        want = {slug: r for slug, r in res.items() if r.get("archive") and r.get("archiveDrive")}
        if not want:
            return []
        if not self.g.headers.get("Authorization") and not archive_drive.Archive.connect(self):
            return []
        folder = (self.get("config/drive") or {}).get("mp3Folder") or archive_drive.MP3_FOLDER
        have = {i: x for i, x in self.query("archiveDrive", "status", "done")}
        out = []
        for slug, r in want.items():
            n = r.get("archiveLast") if isinstance(r.get("archiveLast"), int) and r["archiveLast"] > 0 else KEEP
            files = []
            for nm in r["archiveDrive"]:
                q = f"'{folder}' in parents and trashed = false and name contains '- {nm.replace(chr(39), chr(92) + chr(39))}'"
                j = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files", params={"q": q, "orderBy": "createdTime desc", "pageSize": 1000,
                               "fields": "files(id,name,createdTime)", "supportsAllDrives": "true", "includeItemsFromAllDrives": "true"}, timeout=30)
                j.raise_for_status()
                suf = f" - {nm}.mp3".lower()
                files += [(f, nm) for f in j.json().get("files", []) if f["name"].lower().endswith(suf)]
            files.sort(key=lambda x: x[0]["createdTime"], reverse=True)
            for f, nm in files[:n]:
                sh = have.get(f["id"])
                if not sh:
                    title = re.sub(r"\s*\(online-audio-converter\.com\)|\s+wav\b", "", f["name"][:-len(f" - {nm}.mp3")]).strip(" -")
                    sh = {"status": "done", "slug": slug, "name": r.get("name") or nm, "title": title or "Show",
                          "airDate": f["createdTime"][:10], "airTime": "00:00", "driveId": f["id"]}
                    self.patch(f"archiveDrive/{f['id']}", sh)
                out.append((f"archiveDrive/{f['id']}", sh))
        return out

    def latest(self, done, res):
        """Ids of the shows that count for the archive: all, or a resident's archiveLast latest ones."""
        by = {}
        for sid, sh in done:
            by.setdefault(sh.get("slug"), []).append((sh.get("airDate") or "", sh.get("airTime") or "", sid))
        ok = set()
        for slug, l in by.items():
            n = (res.get(slug) or {}).get("archiveLast")
            l.sort(reverse=True)
            ok |= {x[2] for x in (l[:int(n)] if isinstance(n, int) and n > 0 else l)}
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
        done = [(f"shows/{i}", x) for i, x in self.query("shows", "status", "done")] + self.drive_shows(res)
        ok = self.latest(done, res)
        for sid, sh in done:
            if sid not in ok:
                continue
            if sh.get("mixcloudKey") or sh.get("mixcloudSkip") or not sh.get("airDate") or not sh.get("slug"):
                continue
            if not (res.get(sh["slug"]) or {}).get("archive") or sh["airDate"] < start:
                continue  # only residents with the add-on
            try:
                air = dt.datetime.fromisoformat(f"{sh['airDate']}T{sh.get('airTime') or '00:00'}").replace(tzinfo=TZ)
            except ValueError:
                continue
            if air + dt.timedelta(hours=SHOW_HOURS) > now:
                continue
            todo.append((air, sid, sh))
        todo.sort(key=lambda x: x[0])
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
                self.patch(sid, {"mixcloudKey": hit}); linked += 1; used.add(hit)
                continue
            if not sh.get("driveId"):
                continue
            if int(sh.get("mixcloudRound") or 1) < TRIES_ROUND:
                sh["mixcloudTries"] = 0
            if waiting or uploaded >= UPLOADS_PER_RUN or int(sh.get("mixcloudTries") or 0) >= MAX_TRIES:
                continue
            name = f"{(sh.get('title') or 'Show').strip()} - {(sh.get('name') or '').strip()}".strip(" -")[:100]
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
                self.patch(sid, {"mixcloudKey": k, "mixcloudError": ""}); uploaded += 1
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
        flagged = sum(1 for r in res.values() if r.get("archive"))
        return f"mixcloud: residents with add-on {flagged}, shows to do {len(todo)}, upload attempts {uploaded}, linked {linked}, archive lists {listed}"

    def publish(self, res, ok, done):
        """public/archive: {slug: [{k: Mixcloud key, t: title, d: air date}]} for residents with the add-on."""
        lists = {}
        fresh = {i: x for i, x in self.query("shows", "status", "done")}
        fresh.update({f"archiveDrive/{i}": x for i, x in self.query("archiveDrive", "status", "done")})
        for sid, sh in ((p, fresh.get(p.replace("shows/", ""), fresh.get(p, x))) for p, x in done):
            r = res.get(sh.get("slug")) or {}
            if sid in ok and str(sh.get("mixcloudKey") or "").startswith("/") and r.get("archive"):
                lists.setdefault(sh["slug"], []).append({"k": sh["mixcloudKey"], "t": sh.get("title") or "", "d": sh.get("airDate") or ""})
        for l in lists.values():
            l.sort(key=lambda x: x["d"], reverse=True); del l[KEEP:]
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
