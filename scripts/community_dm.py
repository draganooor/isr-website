"""Direct messages of the residents' community chat (Dragan 21.12.2026: "eine Möglichkeit für Direct Messages in dem
Chatbereich"). Shared helpers for the server scripts that also handle the channels: the watchdog
(community_moderate.py), the translations (community_translate.py) and the push notifications (community_push.py).

Firestore (portal/community.js, firestore.rules):
  dms/{a_b}            one conversation: m [a, b] (the two uids sorted, "isr" for ISR), n {uid: name}, s {uid: slug},
                       lt / lu (newest message and its sender), r {uid: read up to}, a (newest message or edit)
  dms/{a_b}/msgs/{id}  the messages, the same fields as in the channels

Mission Control writes the message first and then a of its conversation, so the scripts look a little further back than
their saved time (MARGIN) and skip what they already did (ok set, trSrc == text, already notified).

Blackboard (Dragan 22.12.2026, portal/board.js): board/{id} is an offer and at the same time the group chat of its author
and everybody interested, with the same conversation fields (m has 1 or more uids) and board/{id}/msgs/{id}. chats() gives
both kinds; _coll says which one it is. The offers themselves are handled like messages of the channel "boardpost"."""
import datetime as dt
import paypal_donations as pp

MARGIN = dt.timedelta(minutes=10)


def ts(v):
    try:
        return dt.datetime.fromisoformat(v.replace("Z", "+00:00")) if isinstance(v, str) else None
    except ValueError:
        return None


def iso(d):
    return d.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def back(since):
    """The saved time minus MARGIN, as Firestore timestamp text."""
    return iso(ts(since) - MARGIN)


def chats(fs, since):
    """Direct message conversations and blackboard group chats with news after `since`."""
    return active(fs, since) + active(fs, since, "board")


def active(fs, since, coll="dms"):
    """Conversations with a new message or an edit (a) after `since`."""
    q = {"structuredQuery": {"from": [{"collectionId": coll}],
                             "where": {"fieldFilter": {"field": {"fieldPath": "a"}, "op": "GREATER_THAN", "value": {"timestampValue": since}}},
                             "orderBy": [{"field": {"fieldPath": "a"}, "direction": "ASCENDING"}], "limit": 300}}
    r = fs.s.post(f"{fs.base}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        doc = d.get("document")
        if not doc:
            continue
        c = {k: pp._val(v) for k, v in doc.get("fields", {}).items()}
        c["_id"] = doc["name"].rsplit("/", 1)[1]
        c["_coll"] = coll
        c["_a"] = (doc["fields"].get("a") or {}).get("timestampValue")
        if isinstance(c.get("m"), list) and (len(c["m"]) == 2 or coll == "board"):
            out.append(c)
    return out


def messages(fs, cid, field, since, limit=100, coll="dms"):
    """Messages of one conversation whose time (t) or edit time (edited) is after `since`, oldest first; each with
    _id, _path, _upd (update time), _raw (the field's timestamp text) and _t_raw (its sending time)."""
    q = {"structuredQuery": {"from": [{"collectionId": "msgs"}],
                             "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "GREATER_THAN", "value": {"timestampValue": since}}},
                             "orderBy": [{"field": {"fieldPath": field}, "direction": "ASCENDING"}], "limit": limit}}
    r = fs.s.post(f"{fs.base}/{coll}/{cid}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        doc = d.get("document")
        if not doc:
            continue
        m = {k: pp._val(v) for k, v in doc.get("fields", {}).items()}
        m["_id"] = doc["name"].rsplit("/", 1)[1]
        m["_path"] = f"{coll}/{cid}/msgs/{m['_id']}"
        m["_upd"] = doc.get("updateTime")
        m["_raw"] = (doc["fields"].get(field) or {}).get("timestampValue")
        m["_t_raw"] = (doc["fields"].get("t") or {}).get("timestampValue") or m["_raw"]
        if m["_raw"] and isinstance(m.get("text"), str):
            out.append(m)
    return out


def context(fs, cid, before, n=8, coll="dms"):
    """The last n messages of the conversation before this one, oldest first, as "Name: text" lines."""
    q = {"structuredQuery": {"from": [{"collectionId": "msgs"}],
                             "where": {"fieldFilter": {"field": {"fieldPath": "t"}, "op": "LESS_THAN", "value": {"timestampValue": before}}},
                             "orderBy": [{"field": {"fieldPath": "t"}, "direction": "DESCENDING"}], "limit": n}}
    r = fs.s.post(f"{fs.base}/{coll}/{cid}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        f = {k: pp._val(v) for k, v in (d.get("document") or {}).get("fields", {}).items()}
        if isinstance(f.get("text"), str) and f.get("ok") is not False:
            who = "Ibiza Stardust Radio" if f.get("isr") else f.get("name") or "?"
            out.append(f"{who}: {f['text'][:400]}" + (" [photo]" if f.get("img") else ""))
    return list(reversed(out))


def name_of(c, uid):
    return "Ibiza Stardust Radio" if uid == "isr" else str((c.get("n") or {}).get(uid) or "?")


def reader_langs(fs, c, sender, cache):
    """Mission Control languages of the people who read a message of `sender` in conversation c: the other member
    (ISR reads German). None = all languages: blackboard chats, whoever joins later reads the older messages too."""
    if c["_coll"] == "board":
        return None
    out = set()
    for u in c["m"]:
        if u == sender:
            continue
        if u == "isr":
            out.add("de"); continue
        if u not in cache:
            acc = fs.get(f"access/{u}") or {}
            cache[u] = str(acc.get("lang") or "en").lower()
        out.add(cache[u])
    return out
