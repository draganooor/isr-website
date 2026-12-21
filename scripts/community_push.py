"""Push notifications for the residents' community chat in Mission Control (Dragan 17.12.2026: web push only, no mails).
Runs in the calendar sync loop (scripts/sync_calendar.py), once a minute, so a message arrives within about a minute.

Why here: the loop already has the service account (GitHub secret GCP_SA_KEY, the same one notify_followers.py uses for
the listeners' Follow pushes). No new secret, no new server, nothing on the Windows server.

Who gets what (communityPush/{uid}, written by the resident's own Mission Control, portal/community-push.js):
  tokens   [push tokens]  one per device where the resident switched notifications on (max 10)
  prefs    {announcements: "all"|"off", general: "all"|"mentions"|"off", collabs: "all"|"mentions"|"off"}
           default: announcements all, Resident Chat and Collab Chat only mentions and replies (DEFAULT below)
  texts    the resident's Mission Control language: channel names and "{name} mentioned you in #{channel}" /
           "{name} replied to you in #{channel}" (translated by hand in resident/lang*, never at runtime)
Nobody gets their own messages. Locked logins (access/{uid}.disabled, e.g. stopped paying) and residents ISR blocked
in the community (communityMod banned) get nothing. A message is "for you" when it has "@Your Name" in it or answers
one of your messages. Several messages of one channel in the same minute: one notification (the newest; a mention wins). Messages older than 30 minutes (sync loop was down) are skipped.
Push tokens that no longer work (app removed, notifications switched off) are deleted.

State: private/communityPush {t: newest message time handled}. The first run only sets it, older messages never go out.
The message is shown in the reader's Mission Control language (access/{uid}.lang), from the chat's own translation
(community_translate.py, Dragan 21.12.2026: everyone reads the chat in their language, the pushes too); the original
only when there is no translation."""
import datetime as dt, re
import paypal_donations as pp
import app_push

CHANNELS = ("announcements", "general", "collabs")
DEFAULT = {"announcements": "all", "general": "mentions", "collabs": "mentions"}
LABEL = {"announcements": "Announcements", "general": "Resident Chat", "collabs": "Collab Chat"}
URL = "resident/#community-"  # relative to the site, push-sw.js makes it a full address
MAX_BODY = 180
TR_WAIT = dt.timedelta(minutes=2)  # longest wait for the chat's translation before the original goes out
STALE = dt.timedelta(minutes=30)  # after a break of the sync loop: no late notifications for old messages


def _ts(v):
    if isinstance(v, str):
        try:
            return dt.datetime.fromisoformat(v.replace("Z", "+00:00"))
        except ValueError:
            return None
    return None


def new_messages(fs, ch, since):
    q = {"structuredQuery": {"from": [{"collectionId": "msgs"}],
                             "where": {"fieldFilter": {"field": {"fieldPath": "t"}, "op": "GREATER_THAN", "value": {"timestampValue": since}}},
                             "orderBy": [{"field": {"fieldPath": "t"}, "direction": "ASCENDING"}], "limit": 200}}
    r = fs.s.post(f"{fs.base}/community/{ch}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        doc = d.get("document")
        if not doc:
            continue
        m = {k: pp._val(v) for k, v in doc.get("fields", {}).items()}
        m["id"] = doc["name"].rsplit("/", 1)[1]
        m["_raw"] = (doc["fields"].get("t") or {}).get("timestampValue")
        m["_t"] = _ts(m["_raw"])
        if m["_t"] and isinstance(m.get("text"), str):
            out.append(m)
    return out


def listall(fs, coll):
    out, tok = {}, None
    while True:
        r = fs.s.get(f"{fs.base}/{coll}", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30)
        r.raise_for_status(); j = r.json()
        for d in j.get("documents", []):
            out[d["name"].rsplit("/", 1)[1]] = {k: pp._val(v) for k, v in d.get("fields", {}).items()}
        tok = j.get("nextPageToken")
        if not tok:
            return out


def mentioned(text, name):
    """'@Name' in the text, not followed by more letters of a longer name."""
    if not name:
        return False
    return re.search(re.escape("@" + name) + r"(?![\w])", text, re.I) is not None


def fill(tpl, **v):
    return re.sub(r"\{(\w+)\}", lambda m: str(v.get(m.group(1), m.group(0))), tpl or "")


def run(s, project, dry=False):
    fs = pp.FS(s, project)
    state = fs.get("private/communityPush") or {}
    since = state.get("t")  # kept as Firestore's own timestamp text (nanoseconds), so no message comes twice
    if not isinstance(since, str) or not _ts(since):
        fs.set("private/communityPush", {"t": dt.datetime.now(dt.timezone.utc)})
        return "community push: started, only messages from now on"
    msgs = {ch: new_messages(fs, ch, since) for ch in CHANNELS}
    now = dt.datetime.now(dt.timezone.utc)
    every = [m for ms in msgs.values() for m in ms]
    if not every:
        return "community push: nothing new"
    # chat watchdog (community_moderate.py): a message still being checked holds back everything after it until the
    # next run; blocked messages (ok false) never go out
    wait = [m["_t"] for m in every if m.get("chk") is True and "ok" not in m]
    if wait:
        cut = min(wait)
        msgs = {ch: [m for m in ms if m["_t"] < cut] for ch, ms in msgs.items()}
        every = [m for ms in msgs.values() for m in ms]
        if not every:
            return "community push: waiting for the check"
    # translations (community_translate.py, a few seconds): the push shows the message in the reader's Mission Control
    # language (Dragan 21.12.2026), so a message not translated yet holds back everything after it, at most TR_WAIT
    pend = [m["_t"] for m in every if m.get("trSrc") != m["text"] and now - m["_t"] < TR_WAIT]
    if pend:
        cut = min(pend)
        msgs = {ch: [m for m in ms if m["_t"] < cut] for ch, ms in msgs.items()}
        every = [m for ms in msgs.values() for m in ms]
        if not every:
            return "community push: waiting for the translation"
    newest = max(every, key=lambda m: m["_t"])["_raw"]
    msgs = {ch: [m for m in ms if m.get("ok") is not False] for ch, ms in msgs.items()}

    subs = {u: d for u, d in listall(fs, "communityPush").items() if isinstance(d.get("tokens"), list) and d["tokens"]}
    sent, dead = 0, {}
    if subs:
        mods = listall(fs, "communityMod")
        reply_uid = {}  # message id -> author uid, for "replied to you"
        for ch, ms in msgs.items():
            for m in ms:
                rid = (m.get("reply") or {}).get("id") if isinstance(m.get("reply"), dict) else None
                if rid and rid not in reply_uid:
                    o = fs.get(f"community/{ch}/msgs/{rid}")
                    reply_uid[rid] = (o or {}).get("uid")
        fcm = f"https://fcm.googleapis.com/v1/projects/{project}/messages:send"
        for uid, sub in subs.items():
            acc = fs.get(f"access/{uid}")
            if not acc or acc.get("disabled") or acc.get("role") in ("guest", "preview") or (mods.get(uid) or {}).get("banned"):
                continue
            prefs = {**DEFAULT, **(sub.get("prefs") or {})}
            texts = sub.get("texts") or {}
            name = acc.get("name") or sub.get("name") or ""
            for ch, ms in msgs.items():
                mode = prefs.get(ch, "off")
                if mode == "off" or not ms:
                    continue
                pick, why = None, ""
                for m in ms:
                    if m.get("uid") == uid or now - m["_t"] > STALE:
                        continue
                    rid = (m.get("reply") or {}).get("id") if isinstance(m.get("reply"), dict) else None
                    w = "mention" if mentioned(m["text"], name) else "reply" if rid and reply_uid.get(rid) == uid else ""
                    if ch == "announcements" or mode == "all" or w:
                        if w or not why:   # newest message, but a mention or reply wins
                            pick, why = m, w or why
                if not pick:
                    continue
                label = "#" + (texts.get(ch) or LABEL[ch])
                who = "Ibiza Stardust Radio" if pick.get("isr") else (pick.get("name") or "")
                if why:
                    title = fill(texts.get(why) or ("{name} mentioned you in #{channel}" if why == "mention" else "{name} replied to you in #{channel}"),
                                 name=who, channel=texts.get(ch) or LABEL[ch])
                else:
                    title = f"{who} · {label}"
                lang = (acc.get("lang") or sub.get("lang") or "en").lower()
                tr = pick.get("tr") if isinstance(pick.get("tr"), dict) and pick.get("trSrc") == pick["text"] else {}
                shown = tr.get(lang) if tr.get(lang) and lang != (pick.get("trLang") or "").lower() else pick["text"]
                body = re.sub(r"\s+", " ", shown).strip()
                if pick.get("img"):  # a photo: the camera in front, or alone without words
                    body = ("📷 " + body).strip()
                if len(body) > MAX_BODY:
                    body = body[:MAX_BODY - 1].rstrip() + "…"
                data = {"kind": "comm", "title": title, "body": body, "url": URL + ch, "tag": "comm-" + ch}
                for tok in list(sub["tokens"]):
                    if dry:
                        print("would send", uid, tok[:10], title, "|", body); sent += 1; continue
                    if app_push.is_app(tok):  # ISR app: native notification, the tap opens the channel
                        msg = app_push.message(tok, title, body, 86400, url=data["url"], tag=data["tag"], data={"kind": "comm"})
                    else:
                        msg = {"token": tok, "data": data, "webpush": {"headers": {"Urgency": "high", "TTL": "86400"},
                                                                       "notification": {"title": title, "body": body, "tag": data["tag"]}}}
                    r = s.post(fcm, json={"message": msg}, timeout=30)
                    if r.ok:
                        sent += 1
                    elif r.status_code == 404 or "UNREGISTERED" in r.text or ("INVALID_ARGUMENT" in r.text and "token" in r.text.lower()):
                        dead.setdefault(uid, set()).add(tok)
                    else:
                        print("community push: FCM error", r.status_code, r.text[:300])
        for uid, toks in dead.items():
            left = [k for k in subs[uid]["tokens"] if k not in toks]
            fs.set(f"communityPush/{uid}", {"tokens": left})
    if not dry:
        fs.s.patch(f"{fs.base}/private/communityPush", params=[("updateMask.fieldPaths", "t")],
                   json={"fields": {"t": {"timestampValue": newest}}}, timeout=30).raise_for_status()
    n = sum(len(ms) for ms in msgs.values())
    return f"community push: {n} new message(s), {sent} notification(s) sent, {sum(len(x) for x in dead.values())} dead token(s) removed"
