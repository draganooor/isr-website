"""Watchdog of the residents' community chat (Dragan 19.12.2026: "Eine automatische Prüfung ist super wichtig für alles,
was in dem Chat passiert ... Alles muss positiv sein."). Every message a resident posts or edits, text and photo, is
checked by Claude against ISR's chat rules (RULES below) before the other residents see it.

How it works (portal/community.js, firestore.rules):
  - Mission Control stores every new or edited resident message with chk = true. Until this script sets ok, only the
    sender and ISR see it.
  - Here Claude looks at the message (text, the photo if there is one, the message it answers and the last messages of
    the channel for context, so sarcasm or a jab at someone is recognised) and sets
        ok = true                 everyone sees it
        ok = false, why = "..."   blocked: hidden from the others, the DJ sees "This message can't be posted in the
                                  community." and ISR finds it on the admin page (tab Community, "Blockierte
                                  Nachrichten", communityBlocked) with "Freigeben" (Dragan decides in the end)
  - When the check fails 3 times (API down), the message is blocked with a technical reason, so nothing unchecked
    goes out; ISR can release it.
ISR's own messages are never checked. Older messages from before the watchdog (no chk) stay as they are.

Runs in the same background thread as the translations (community_translate.watch): communityMeta/last changes with every
new post, looked at every 2 seconds, so a message is usually visible to everyone 2 to 5 seconds after sending.
The Claude API key comes from Firestore adminsecrets/anthropic (admin page, tab Community), like the translations.
Model: Claude Haiku 5.5. State: private/communityModerate {t, e}: every message up to these times is decided."""
import base64, datetime as dt, json, os, urllib.parse
import paypal_donations as pp
import community_translate as ct

CHANNELS = ("general", "collabs")  # announcements: ISR only
MODEL = "claude-haiku-5-5"
BUCKET = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "chat-config.json")))["firebase"]["storageBucket"]
BACKFILL = dt.timedelta(days=1)
LABEL = {"general": "Resident Chat", "collabs": "Collab Chat"}

RULES = """You guard the private community chat of the paying resident DJs of Ibiza Stardust Radio (ISR), an internet
radio station from Ibiza. The owner wants the chat to be 100% positive, friendly and about music. Decide whether the new
message (its text and, if there is one, its photo) may be shown to everyone.

BLOCK the message if it does any of the following:
1. Mentions, promotes or hints at any other radio station, web radio, radio show on another station, radio residency
   elsewhere, or another streaming/broadcast platform or community (e.g. "my show on XYZ Radio", "tune in to ... FM",
   a link to another radio, a flyer or logo of another radio in the photo). Text in the photo counts too.
   Allowed: the DJ's own social media, own tracks, gigs in clubs and events, Mixcloud/SoundCloud links of their own sets.
2. Says anything negative about Ibiza Stardust Radio or its team, complains about ISR or spreads doubt about it.
3. Is negative in general: complaining, moaning, bad vibes, drama, criticism of people, arguments.
4. Attacks, insults, mocks or puts down anybody, also indirectly: sarcasm or irony aimed at a person, singling someone
   out, passive-aggressive remarks, "funny" jabs. Look at the earlier messages to understand who is meant.
5. Is too personal or private (health, relationships, money troubles, private conflicts, personal data of others).
6. Politics, religion as a debate, war, elections, or anything racist, sexist, homophobic or hateful.
7. Sexual or nude content, violence, gore, drugs being taken, weapons, offensive gestures, or other inappropriate photos.
8. Spam, scams, chain messages, selling unrelated things.

ALLOW everything that is friendly and positive: greetings, congratulations, music talk, gear, tracks, sets, gigs,
collab requests, B2B or remix offers, studio and party photos, flyers of club events, thanks, jokes that hurt nobody.
When a message is harmless, allow it; don't block for spelling, language or short replies like "thanks" or emojis.

Answer with ok (true = show it, false = block it) and, only when blocking, why: a very short reason IN GERMAN for the
station owner (max. 12 words), e.g. "Anderes Radio erwähnt (XYZ FM)" or "Sarkastisch gegen einen anderen DJ"."""
SCHEMA = {"type": "object", "properties": {"ok": {"type": "boolean"}, "why": {"type": "string"}},
          "required": ["ok", "why"], "additionalProperties": False}
FAILS = {}


def _ts(v):
    return ct._ts(v)


def context(fs, ch, before, n=8):
    """The last n messages of the channel before this one, oldest first, as "Name: text" lines."""
    q = {"structuredQuery": {"from": [{"collectionId": "msgs"}],
                             "where": {"fieldFilter": {"field": {"fieldPath": "t"}, "op": "LESS_THAN", "value": {"timestampValue": before}}},
                             "orderBy": [{"field": {"fieldPath": "t"}, "direction": "DESCENDING"}], "limit": n}}
    r = fs.s.post(f"{fs.base}/community/{ch}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        f = {k: pp._val(v) for k, v in (d.get("document") or {}).get("fields", {}).items()}
        if isinstance(f.get("text"), str) and f.get("ok") is not False:
            who = "Ibiza Stardust Radio" if f.get("isr") else f.get("name") or "?"
            out.append(f"{who}: {f['text'][:400]}" + (" [photo]" if f.get("img") else ""))
    return list(reversed(out))


def photo(s, img):
    path = (img or {}).get("path") if isinstance(img, dict) else None
    if not path:
        return None
    r = s.get(f"https://storage.googleapis.com/storage/v1/b/{BUCKET}/o/{urllib.parse.quote(path, safe='')}",
              params={"alt": "media"}, timeout=60)
    r.raise_for_status()
    kind = r.headers.get("Content-Type", "image/jpeg").split(";")[0]
    return kind if kind in ("image/jpeg", "image/png", "image/webp") else "image/jpeg", base64.b64encode(r.content).decode()


def judge(client, s, fs, ch, m):
    """(ok, why) for one message."""
    lines = context(fs, ch, m["_t_raw"])
    rp = m.get("reply") if isinstance(m.get("reply"), dict) else None
    txt = (f"Channel: #{LABEL[ch]}\n\nEarlier messages (context only, already checked):\n<context>\n" + ("\n".join(lines) or "(none)")
           + "\n</context>\n\n" + (f"The new message answers {rp.get('name', '?')}: \"{str(rp.get('text', ''))[:200]}\"\n\n" if rp else "")
           + f"New message by {m.get('name') or '?'}" + (" (with the photo above)" if m.get("img") else "")
           + f":\n<message>\n{m.get('text') or '(no text, only the photo)'}\n</message>")
    content = []
    ph = photo(s, m.get("img"))
    if ph:
        content.append({"type": "image", "source": {"type": "base64", "media_type": ph[0], "data": ph[1]}})
    content.append({"type": "text", "text": txt})
    r = client.messages.create(model=MODEL, max_tokens=300, system=RULES,
                               output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
                               messages=[{"role": "user", "content": content}])
    if r.stop_reason == "refusal":  # the model won't even look at it: certainly not for the chat
        return False, "Von der KI-Prüfung abgelehnt (unangemessen)"
    out = json.loads(next(b.text for b in r.content if b.type == "text"))
    return bool(out.get("ok")), ("" if out.get("ok") else (str(out.get("why") or "Nicht positiv / gegen die Chat-Regeln").strip()[:200]))


def pending(fs, ch, field, since):
    q = {"structuredQuery": {"from": [{"collectionId": "msgs"}],
                             "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "GREATER_THAN", "value": {"timestampValue": since}}},
                             "orderBy": [{"field": {"fieldPath": field}, "direction": "ASCENDING"}], "limit": 100}}
    r = fs.s.post(f"{fs.base}/community/{ch}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        doc = d.get("document")
        if not doc:
            continue
        m = {k: pp._val(v) for k, v in doc.get("fields", {}).items()}
        m["_id"] = doc["name"].rsplit("/", 1)[1]
        m["_path"] = f"community/{ch}/msgs/{m['_id']}"
        m["_upd"] = doc.get("updateTime")
        m["_raw"] = (doc["fields"].get(field) or {}).get("timestampValue")
        m["_t_raw"] = (doc["fields"].get("t") or {}).get("timestampValue") or m["_raw"]
        if m["_raw"]:
            out.append(m)
    return out


def decide(fs, ch, m, ok, why):
    """Store the verdict, but only if the message didn't change since it was read (an edit gets its own check)."""
    fields = {"ok": pp._enc(ok)}
    mask = ["ok", "why"]
    if not ok:
        fields["why"] = pp._enc(why)
    params = [("updateMask.fieldPaths", f) for f in mask] + [("currentDocument.updateTime", m["_upd"])]
    r = fs.s.patch(f"{fs.base}/{m['_path']}", params=params, json={"fields": fields}, timeout=30)
    if r.status_code in (400, 404, 409, 412):  # changed in the meantime (edit, reaction) or deleted: look again next time
        return False
    r.raise_for_status()
    if not ok:
        img = m.get("img") if isinstance(m.get("img"), dict) else {}
        fs.add("communityBlocked", {"uid": m.get("uid") or "", "slug": m.get("slug") or "", "name": m.get("name") or "", "ch": ch,
                                    "text": (m.get("text") or "")[:2000], "why": why, "msg": m["_id"],
                                    **({"img": img["url"]} if isinstance(img.get("url"), str) else {}),
                                    "by": "ki", "t": dt.datetime.now(dt.timezone.utc)})
    return True


def run(s, project, client):
    fs = pp.FS(s, project)
    if not client:
        return "community check: no API key yet (admin page, tab Community), skipped"
    state = fs.get("private/communityModerate") or {}
    start = (dt.datetime.now(dt.timezone.utc) - BACKFILL).strftime("%Y-%m-%dT%H:%M:%SZ")
    new = {}
    done = blocked = 0
    for key, field in (("t", "t"), ("e", "edited")):
        since = state.get(key) if _ts(state.get(key)) else start
        safe, stuck_any = [], []
        for ch in CHANNELS:
            upto, stuck = since, False
            for m in pending(fs, ch, field, since):
                if m.get("chk") is True and "ok" not in m and not m.get("isr"):
                    try:
                        ok, why = judge(client, s, fs, ch, m)
                    except Exception as e:
                        FAILS[m["_path"]] = FAILS.get(m["_path"], 0) + 1
                        print("community check failed:", m["_path"], type(e).__name__, str(e)[:200], flush=True)
                        if FAILS[m["_path"]] < 3:
                            stuck = True; break
                        ok, why = False, "Prüfung nicht möglich (technischer Fehler), bitte selbst ansehen"
                    if not decide(fs, ch, m, ok, why):
                        stuck = True; break
                    FAILS.pop(m["_path"], None)
                    done += 1; blocked += not ok
                upto = m["_raw"]
            (stuck_any if stuck else safe).append(upto)
        # everything up to the saved time is decided: with a stuck channel only up to its last decided message
        new[key] = min(stuck_any, key=_ts) if stuck_any else max(safe, key=_ts)
    if new["t"] != state.get("t") or new["e"] != state.get("e"):
        fs.s.patch(f"{fs.base}/private/communityModerate", json={"fields": {k: {"timestampValue": v} for k, v in new.items()}},
                   timeout=30).raise_for_status()
    return f"community check: {done} checked, {blocked} blocked" if done else "community check: nothing new"
