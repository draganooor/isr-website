"""Covers of the coming resident shows for "Coming up" on the homepage (Dragan, 09.12.2026: every resident show is
uploaded with a cover, so Coming up should always show it).

RadioKing's public "next" list only reaches about 2 hours ahead, so for the days after that the cover comes from the
sheet "4. Resident Upload" (column H, the cover the DJ uploaded with the show; read via mixcloud_archive.Mixcloud.sheet).
Each cover of a show between today and next Monday is copied once into Firebase Storage under photos/covers/ (the
photos/ path is public, see storage.rules) with a download token, and the list {"YYYY-MM-DDTHH:MM": url} (Ibiza time)
goes to the public Firestore document public/covers. The homepage looks up a slot's start there.
Only the image and the air time are published: no names, e-mails or other details from the sheet.
"""
import datetime as dt, json, uuid
import requests
import archive_drive
import mixcloud_archive

TZ = mixcloud_archive.TZ
MAX_BYTES = 10 * 1024 * 1024
_DONE = {}  # Drive id of a cover -> public URL (this job's memory; the list in public/covers survives restarts)


class Covers(mixcloud_archive.Mixcloud):
    def public_url(self, path, token):
        return (f"https://firebasestorage.googleapis.com/v0/b/{archive_drive.BUCKET}/o/"
                f"{requests.utils.quote(path, safe='')}?alt=media&token={token}")

    def copy(self, cid, key):
        """Copies the Drive image cid into photos/covers/<key>-<cid>.<ext>; returns its public URL or ""."""
        m = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{cid}", params={"fields": "mimeType,size", "supportsAllDrives": "true"}, timeout=30)
        m.raise_for_status(); m = m.json()
        mime = m.get("mimeType", "")
        if not mime.startswith("image/") or int(m.get("size") or 0) > MAX_BYTES:
            return ""
        b = self.g.get(f"{archive_drive.DRIVE}/drive/v3/files/{cid}", params={"alt": "media", "supportsAllDrives": "true"}, timeout=60)
        b.raise_for_status()
        ext = {"image/png": "png", "image/webp": "webp", "image/gif": "gif"}.get(mime, "jpg")
        path, token = f"photos/covers/{key.replace(':', '')}-{cid}.{ext}", str(uuid.uuid4())
        up = self.s.post(f"{archive_drive.GCS}/upload/storage/v1/b/{archive_drive.BUCKET}/o", params={"uploadType": "multipart"},
                         files={"meta": (None, json.dumps({"name": path, "contentType": mime, "cacheControl": "public, max-age=604800",
                                                           "metadata": {"firebaseStorageDownloadTokens": token}}), "application/json"),
                                "file": (None, b.content, mime)}, timeout=60)
        up.raise_for_status()
        return self.public_url(path, token)

    def run(self):
        if not archive_drive.Archive.connect(self):
            return "covers: not connected"
        today = dt.datetime.now(TZ).date()
        last = today + dt.timedelta(days=7 - today.weekday() + 1)  # up to and including next Monday, like the schedule
        old = json.loads((self.get("public/covers") or {}).get("json") or "{}")
        out, new = {}, 0
        for row in self.sheet().values():
            day, time, cid = row.get("day"), row.get("time"), row.get("cover")
            if not (day and time and cid) or not (today.isoformat() <= day <= last.isoformat()):
                continue
            key = f"{day}T{time}"
            url = _DONE.get(cid) or next((u for k, u in old.items() if k == key and cid in u), "")
            if not url:
                try:
                    url = self.copy(cid, key); new += 1
                except Exception as e:
                    print(f"covers: {key} not copied: {e}")
                    continue
            if url:
                _DONE[cid] = url
                out[key] = url  # a later row (re-upload) for the same air time wins
        data = json.dumps(dict(sorted(out.items())), ensure_ascii=False)
        if data != json.dumps(dict(sorted(old.items())), ensure_ascii=False):
            self.patch("public/covers", {"json": data})
        return f"covers: {len(out)} shows, {new} new"


def run(s, project):
    return Covers(s, project).run()
