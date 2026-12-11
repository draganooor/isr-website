"""Old profile changes still waiting in "edits" go live (runs in the calendar sync loop).

Since 08.12.2026 a resident's changes under "Your page" go live straight away (pages/{slug}, resident/app.js), without
ISR's approval (Dragan). Changes sent before that were left in edits/{uid} with status "pending": each one is published
to pages/{slug} like a change the resident made themselves, unless the resident has published a newer page since.
Sentences that break the house rules are taken out by ISR afterwards, as for every page."""
import datetime as dt
from paypal_donations import FS


def _dt(t):
    """Firestore timestamp (string from FS.get) → datetime, so it is written back as a timestamp."""
    if not t:
        return None
    return dt.datetime.fromisoformat(str(t).replace("Z", "+00:00"))


def _ms(t):
    d = _dt(t)
    return d.timestamp() if d else 0


def run(s, project):
    fs, done = FS(s, project), []
    for uid, e in fs.query("edits", "status", "pending"):
        slug = e.get("slug")
        if not slug:
            continue
        prev = fs.get(f"pages/{slug}") or {}
        if _ms(prev.get("t")) < _ms(e.get("t")):
            fs.set(f"pages/{slug}", {"uid": e.get("uid") or uid, "slug": slug, "name": e.get("name") or prev.get("name") or slug,
                                     "bio": e.get("bio") or "", "links": e.get("links") or {},
                                     "photoUrl": e.get("photoUrl") or prev.get("photoUrl") or "", "removed": "",
                                     "t": _dt(e.get("t")) or dt.datetime.now(dt.timezone.utc)}, merge=False)
            done.append(slug)
        fs.set(f"edits/{uid}", {"status": "approved", "auto": True})
    return f"profile changes published: {', '.join(done) or 'none'}"
