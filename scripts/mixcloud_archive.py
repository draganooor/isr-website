"""Show archive: every aired resident show goes to ISR's Mixcloud channel, and residents with the archive add-on get their past
shows as Mixcloud players on their resident page. Runs inside the calendar sync loop (every 5 minutes, see sync_calendar.py).

1. Mixcloud access: ISR connects its Mixcloud account once on the admin page ("Mit Mixcloud verbinden"). Mixcloud sends the
   browser back to the admin page with a one-time code, which the page leaves in config/mixcloudConnect; this script swaps it
   for an access token, kept in private/mixcloud (no browser can read it, Firestore rules deny it).
   Needs the repository secret MIXCLOUD_CLIENT_SECRET (of the Mixcloud app whose client ID is in config/mixcloud).
2. Shows marked as aired on the admin page ("Programmiert", status "done") with a copy in Google Drive (archive_drive.py) are
   uploaded to Mixcloud once their air time is over: name "Show title - DJ name", the DJ's photo, the caption.
   At most one upload per run. A show that is already on the channel (uploaded by hand, same title and DJ) is only linked.
   Shows that aired before config/mixcloud "from" (the day Mixcloud was connected, can be changed on the admin page)
   are only linked, never uploaded, so the channel gets no flood of old shows.
   With config/mixcloud "scope" = "archive" only shows of residents with the add-on are uploaded.
   Residents with the add-on and a Mixcloud link on their page are tagged as host (Mixcloud Pro; ignored by Mixcloud
   until the DJ accepted ISR's host invitation).
3. public/archive (readable by everyone) lists the Mixcloud shows of each resident with "archive": true in residents.json
   (set by the Patreon sync for residents paying the add-on). The resident page shows them as players."""
import datetime as dt, json, os, re, tempfile, unicodedata
from zoneinfo import ZoneInfo
import requests
import archive_drive

TZ = ZoneInfo("Europe/Madrid")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MC_API = os.environ.get("MIXCLOUD_API", "https://api.mixcloud.com")
MC_UPLOAD = os.environ.get("MIXCLOUD_UPLOAD", "https://upload-api.mixcloud.com/")
MC_TOKEN = os.environ.get("MIXCLOUD_TOKEN_URL", "https://www.mixcloud.com/oauth/access_token")
RESIDENTS_URL = os.environ.get("RESIDENTS_URL", "https://raw.githubusercontent.com/draganooor/isr-website/main/residents.json")
SHOW_HOURS = 3      # an upload waits until this long after the show started
MAX_TRIES = 3       # failed uploads of one show before it is left alone (shown on the admin page)
KEEP = 300          # shows listed per resident
CHANNEL_MINUTES = 30  # how long the list of shows on ISR's channel is reused
_cache = {"t": None, "user": None, "shows": {}}


def key(x):
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", x)


def djkey(x):
    k = key(x)
    return re.sub(r"^dj", "", k) or k


def mc_user(url):
    """Mixcloud username from a profile link like https://www.mixcloud.com/name/ ("" when it isn't one)."""
    m = re.match(r"^https?://(?:www\.|m\.)?mixcloud\.com/([^/?#]+)/?(?:[?#].*)?$", str(url or ""), re.I)
    return m.group(1) if m and m.group(1).lower() not in ("live", "upload", "discover", "select", "pro") else ""


class Mixcloud(archive_drive.Archive):
    def connect(self):
        conf = self.get("config/mixcloud") or {}
        priv = self.get("private/mixcloud") or {}
        cid, secret = conf.get("clientId"), os.environ.get("MIXCLOUD_CLIENT_SECRET", "").strip()
        if not cid or not secret:
            return None
        con = self.get("config/mixcloudConnect") or {}
        if con.get("code"):
            r = requests.get(MC_TOKEN, params={"client_id": cid, "redirect_uri": con.get("redirect") or "", "client_secret": secret,
                                               "code": con["code"]}, timeout=30)
            self.s.delete(f"{self.fs}/config/mixcloudConnect", timeout=30)
            tok = r.json().get("access_token") if r.ok else None
            if not tok:
                self.patch("config/mixcloud", {"status": "error", "pending": False, "error": f"Verbinden mit Mixcloud hat nicht geklappt ({r.status_code}). Bitte nochmal tippen."})
                return None
            priv = {"token": tok}
            self.patch("private/mixcloud", priv)
            me = requests.get(f"{MC_API}/me/", params={"access_token": tok}, timeout=30)
            user = me.json().get("username", "") if me.ok else ""
            upd = {"status": "connected", "error": "", "pending": False, "user": user}
            if not conf.get("from"):
                upd["from"] = dt.datetime.now(TZ).date().isoformat()
            self.patch("config/mixcloud", upd)
        return priv.get("token") or None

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
        data = {"name": name, "description": desc[:1000]}
        r = res.get(sh.get("slug")) or {}
        host = mc_user((r.get("links") or {}).get("mixcloud"))
        if host and r.get("archive"):
            data["hosts-0-username"] = host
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
                up = requests.post(MC_UPLOAD, params={"access_token": tok}, data=data, files=files, timeout=1800)
            finally:
                if pic:
                    pic.close()
        j = up.json() if up.headers.get("content-type", "").startswith("application/json") else {}
        if not up.ok or not (j.get("result") or {}).get("success"):
            raise RuntimeError(f"Mixcloud upload {up.status_code}: {json.dumps(j)[:300] or up.text[:300]}")
        return j["result"].get("key") or "-"  # "-": uploaded, key unknown (never uploaded again, not listed)

    def run(self):
        tok = self.connect()
        if not tok:
            return "mixcloud: not connected"
        conf = self.get("config/mixcloud") or {}
        res = self.residents()
        now = dt.datetime.now(TZ)
        start = conf.get("from") or now.date().isoformat()
        only_archive = conf.get("scope") == "archive"
        todo, channel, uploaded, linked = [], None, 0, 0
        for sid, sh in self.query("shows", "status", "done"):
            if sh.get("mixcloudKey") or sh.get("mixcloudSkip") or not sh.get("airDate") or not sh.get("slug"):
                continue
            try:
                air = dt.datetime.fromisoformat(f"{sh['airDate']}T{sh.get('airTime') or '00:00'}").replace(tzinfo=TZ)
            except ValueError:
                continue
            if air + dt.timedelta(hours=SHOW_HOURS) > now:
                continue
            todo.append((air, sid, sh))
        todo.sort(key=lambda x: x[0])
        for air, sid, sh in todo:
            if channel is None:
                channel = self.channel(conf.get("user") or "")
            nm, dj, ti = key(f"{sh.get('title')} - {sh.get('name')}"), djkey(sh.get("name")), key(sh.get("title"))
            hit = channel.get(nm) or next((k for n, k in channel.items() if ti and dj and ti in n and dj in n), None)
            if hit:
                self.patch(f"shows/{sid}", {"mixcloudKey": hit}); linked += 1
                continue
            if sh["airDate"] < start or not sh.get("driveId") or (only_archive and not (res.get(sh["slug"]) or {}).get("archive")):
                continue
            if uploaded or (sh.get("mixcloudTries") or 0) >= MAX_TRIES:
                continue
            if not self.g.headers.get("Authorization") and not archive_drive.Archive.connect(self):
                return "mixcloud: Google Drive not connected, nothing to upload from"
            try:
                k = self.upload(tok, sh, res)
                self.patch(f"shows/{sid}", {"mixcloudKey": k, "mixcloudError": ""}); uploaded += 1
                channel[nm] = k
            except Exception as e:
                tries = (sh.get("mixcloudTries") or 0) + 1
                self.patch(f"shows/{sid}", {"mixcloudTries": tries, "mixcloudError": str(e)[:300]})
                if tries >= MAX_TRIES:
                    self.patch("config/mixcloud", {"error": f"Upload von „{sh.get('title')}“ ({sh.get('name')}) klappt nicht: {str(e)[:200]}"})
                uploaded += 1  # one attempt per run, also when it failed
        listed = self.publish(res)
        return f"mixcloud: uploaded {uploaded}, linked {linked}, residents with archive {listed}"

    def publish(self, res):
        """public/archive: {slug: [{k: Mixcloud key, t: title, d: air date}]} for residents with the add-on."""
        lists = {}
        for sid, sh in self.query("shows", "status", "done"):
            r = res.get(sh.get("slug")) or {}
            if str(sh.get("mixcloudKey") or "").startswith("/") and r.get("archive"):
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
