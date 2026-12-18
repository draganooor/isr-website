"""Entries of the Mission Control activity log (activity/{id}, admin tab "Protokoll", see portal/activity.js) for what the
server does by itself, e.g. logins created, locked or unlocked because of Patreon. Never stops the caller on an error."""
import datetime as dt


def log(fs, kind, text, uid="", slug="", name="", role="system", ref="", t=None, doc_id=None):
    data = {"uid": uid or "", "slug": slug or "", "name": name or "", "role": role, "kind": kind, "text": str(text)[:400],
            "ref": ref or "", "t": t or dt.datetime.now(dt.timezone.utc), "by": "server"}
    try:
        if doc_id:
            fs.set(f"activity/{doc_id}", data, merge=False)
        else:
            fs.add("activity", data)
    except Exception as e:  # the log must never break a sync
        print("activity log:", e)
