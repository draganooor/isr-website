"""Translations of the posts in the residents' community chat (Dragan 19.12.2026: a post that is not in English gets a
translation in brackets in smaller grey type; then: "kannst du es für jeden in die Sprache übersetzen, die er für Mission
Control gewählt hat?"). Every post is translated into all Mission Control languages (portal/i18n.js LANGS); each resident
sees the one of the language they chose in Mission Control, unless the post is already in that language.
Runs in its own thread next to the calendar sync loop (scripts/sync_calendar.py, watch()): it looks at communityMeta/last
(written with every new post) every 2 seconds, so a new post is translated within a few seconds (Dragan 19.12.2026:
"Können wir nicht schneller übersetzen?"); edits are picked up by a full check every 20 seconds. The 40 languages are
translated in 5 requests at the same time, so a long post doesn't take longer than a short one. Translations come from Claude (Anthropic API), never Google Translate (Dragan 13.12.).

The DJ's own text is never changed. The script only adds two fields to the message:
  tr     {language code: translation} for all Mission Control languages ({} = the post has no words, e.g. only emojis)
  trLang language of the post (ISO 639-1 code, "" when it has no words); nobody gets a translation into that language
  trSrc  the exact text that was translated. portal/community.js shows tr only while trSrc == text, so after the DJ
         edits the post the old translation disappears until the edited text is translated (picked up via "edited").

The Claude API key is entered on the admin page (tab Community, admin/translate.js) and read from Firestore
adminsecrets/anthropic (Dragan: no new secrets on GitHub). Without a key the script does nothing.
Model: Claude Haiku 5.5, plenty for translating short chat posts, about 0.2 cent per post for all 40 languages.
State: private/communityTranslate {t, e}: newest message time / edit time handled. The first run looks 7 days back,
so posts that are already in the chat get their translation too.
Direct messages (Dragan 21.12.2026, community_dm.py) are translated only into the language of the other person of the
conversation (ISR: German); state d = newest conversation activity handled. The group chats of the blackboard (Dragan
22.12.2026) go the same way, but into all languages."""
import datetime as dt, json, re, threading, time
from concurrent.futures import ThreadPoolExecutor
import paypal_donations as pp

CHANNELS = ("announcements", "general", "collabs", "test", "boardpost")  # test: only ISR and the test login; boardpost: the offers on the blackboard (portal/board.js)
BACKFILL = dt.timedelta(days=7)
MODEL = "claude-haiku-5-5"
LANGS = {"en": "English", "de": "German", "es": "Spanish", "it": "Italian", "fr": "French", "pt": "Portuguese", "nl": "Dutch",
         "da": "Danish", "cs": "Czech", "el": "Greek", "et": "Estonian", "fi": "Finnish", "hu": "Hungarian", "bg": "Bulgarian",
         "hr": "Croatian", "bs": "Bosnian", "sr": "Serbian (Latin script)", "tr": "Turkish", "ja": "Japanese",
         "pl": "Polish", "ro": "Romanian", "sk": "Slovak", "sl": "Slovenian", "mk": "Macedonian", "sq": "Albanian", "sv": "Swedish",
         "no": "Norwegian (Bokmål)", "lt": "Lithuanian", "lv": "Latvian", "ru": "Russian", "uk": "Ukrainian", "ca": "Catalan",
         "ar": "Arabic", "he": "Hebrew", "zh": "Chinese (Simplified)", "ko": "Korean", "hi": "Hindi", "id": "Indonesian",
         "vi": "Vietnamese", "th": "Thai"}  # = portal/i18n.js LANGS
SYSTEM = """You translate posts from a chat of DJs (residents of an internet radio station) for the other members.
First name the language the post is written in, as an ISO 639-1 code (e.g. "es"); for a post in several languages, the main one.
Then translate the whole post into each of the requested languages: natural, casual chat language, same meaning and tone.
Keep @mentions, names, track and show titles, links, emojis, hashtags and line breaks as they are. Add nothing, explain nothing.
For the language the post is already written in, return the post unchanged."""
GROUPS = [list(LANGS)[i:i + 8] for i in range(0, len(LANGS), 8)]  # 5 requests side by side


def schema(codes):
    return {"type": "object", "properties": {"lang": {"type": "string"}, **{k: {"type": "string"} for k in codes}},
            "required": ["lang", *codes], "additionalProperties": False}


def _ts(v):
    try:
        return dt.datetime.fromisoformat(v.replace("Z", "+00:00")) if isinstance(v, str) else None
    except ValueError:
        return None


def msgs_path(ch):
    """Collection of a channel's messages; the offers of the blackboard are the documents of board/ themselves."""
    return "board" if ch == "boardpost" else f"community/{ch}/msgs"


def parent_of(path):
    return "/" + path.rsplit("/", 1)[0] if "/" in path else ""


def changed(fs, ch, field, since):
    """Messages of one channel whose time (t) or edit time (edited) is after `since`."""
    path = msgs_path(ch)
    q = {"structuredQuery": {"from": [{"collectionId": path.rsplit("/", 1)[-1]}],
                             "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "GREATER_THAN", "value": {"timestampValue": since}}},
                             "orderBy": [{"field": {"fieldPath": field}, "direction": "ASCENDING"}], "limit": 200}}
    r = fs.s.post(f"{fs.base}{parent_of(path)}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        doc = d.get("document")
        if not doc:
            continue
        m = {k: pp._val(v) for k, v in doc.get("fields", {}).items()}
        m["_path"] = path + "/" + doc["name"].rsplit("/", 1)[1]
        m["_raw"] = (doc["fields"].get(field) or {}).get("timestampValue")
        if isinstance(m.get("text"), str) and m["_raw"]:
            out.append(m)
    return out


def _part(client, text, codes):
    want = ", ".join(f"{k} = {LANGS[k]}" for k in codes)
    # streamed: the SDK wants streaming for a high max_tokens
    with client.messages.stream(
            model=MODEL, max_tokens=16000, system=SYSTEM,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema(codes)}},
            messages=[{"role": "user", "content": f"Languages: {want}\n\nPost:\n<post>\n{text}\n</post>"}]) as st:
        r = st.get_final_message()
    if r.stop_reason in ("refusal", "max_tokens"):
        raise RuntimeError(f"no translation ({r.stop_reason})")
    return json.loads(next(b.text for b in r.content if b.type == "text"))


def translate(client, text, codes=None):
    """(language of the post, {language code: translation}); ("", {}) when the post has no words.
    codes: only these languages (direct messages), else all of LANGS."""
    if not re.search(r"[^\W\d_]{2,}", text):  # no words at all: emojis, numbers, punctuation
        return "", {}
    groups = GROUPS if codes is None else [sorted(c for c in codes if c in LANGS) or ["en"]]
    with ThreadPoolExecutor(len(groups)) as ex:
        parts = list(ex.map(lambda codes: _part(client, text, codes), groups))
    langs = [str(p.pop("lang", "")).lower()[:2] for p in parts]
    lang = max(set(langs), key=langs.count)
    out = {k: v for p in parts for k, v in p.items()}
    return lang, {k: v.strip() for k, v in out.items() if k in LANGS and isinstance(v, str) and v.strip()}


def save(fs, path, lang, tr, src):
    # currentDocument.exists: a message deleted in the meantime must not come back as an empty document
    params = [("updateMask.fieldPaths", f) for f in ("tr", "trLang", "trSrc")] + [("currentDocument.exists", "true")]
    fields = {"tr": {"mapValue": {"fields": {k: pp._enc(v) for k, v in tr.items()}}}, "trLang": pp._enc(lang), "trSrc": pp._enc(src)}
    r = fs.s.patch(f"{fs.base}/{path}", params=params, json={"fields": fields}, timeout=30)
    if r.status_code not in (404, 400):  # 404/400: the message was deleted
        r.raise_for_status()


FAILS = {}  # (message, text): failed attempts in this job
_KEY = {"key": None, "client": None, "t": 0}


def _client(fs):
    """The API client, with the key from Firestore read again every 5 minutes (a new key in the admin works right away)."""
    if time.time() - _KEY["t"] > 300:
        key = str((fs.get("adminsecrets/anthropic") or {}).get("key") or "").strip()
        if key != _KEY["key"]:
            import anthropic
            _KEY.update(key=key, client=anthropic.Anthropic(api_key=key) if key else None)
        _KEY["t"] = time.time()
    return _KEY["client"]


def run(s, project):
    fs = pp.FS(s, project)
    client = _client(fs)
    if not client:
        return "community translate: no API key yet (admin page, tab Community), skipped"
    state = fs.get("private/communityTranslate") or {}
    start = (dt.datetime.now(dt.timezone.utc) - BACKFILL).strftime("%Y-%m-%dT%H:%M:%SZ")
    since_t = state.get("t") if _ts(state.get("t")) else start
    since_e = state.get("e") if _ts(state.get("e")) else start
    done = translated = 0; lags = []
    new_t, new_e = since_t, since_e
    for ch in CHANNELS:
        for field, since in (("t", since_t), ("edited", since_e)):
            for m in changed(fs, ch, field, since):
                if m.get("trSrc") != m["text"] and FAILS.get((m["_path"], m["text"]), 0) < 3:
                    try:
                        lang, tr = translate(client, m["text"])
                    except Exception:  # retried (the state is not moved); after 3 failures this text is left out
                        FAILS[(m["_path"], m["text"])] = FAILS.get((m["_path"], m["text"]), 0) + 1
                        raise
                    save(fs, m["_path"], lang, tr, m["text"])
                    done += 1; translated += lang not in ("", "en")
                    if field == "t":  # seconds from sending to the saved translation, for the log
                        lags.append(round((dt.datetime.now(dt.timezone.utc) - _ts(m["_raw"])).total_seconds(), 1))
                if field == "t" and _ts(m["_raw"]) > _ts(new_t):
                    new_t = m["_raw"]
                if field == "edited" and _ts(m["_raw"]) > _ts(new_e):
                    new_e = m["_raw"]
    # direct messages: only into the language of the one who reads it (community_dm.py)
    import community_dm as dmx
    since_d = state.get("d") if _ts(state.get("d")) else start
    look, new_d, langs = dmx.back(since_d), since_d, {}
    for c in dmx.chats(fs, look):
        for field in ("t", "edited"):
            for m in dmx.messages(fs, c["_id"], field, look, coll=c["_coll"]):
                if m.get("trSrc") != m["text"] and FAILS.get((m["_path"], m["text"]), 0) < 3:
                    try:
                        lang, tr = translate(client, m["text"], dmx.reader_langs(fs, c, "isr" if m.get("isr") else m.get("uid"), langs))
                    except Exception:
                        FAILS[(m["_path"], m["text"])] = FAILS.get((m["_path"], m["text"]), 0) + 1
                        raise
                    save(fs, m["_path"], lang, tr, m["text"])
                    done += 1; translated += lang not in ("", "en")
                    if field == "t":
                        lags.append(round((dt.datetime.now(dt.timezone.utc) - _ts(m["_raw"])).total_seconds(), 1))
        if c["_a"] and _ts(c["_a"]) > _ts(new_d):
            new_d = c["_a"]
    if new_t != state.get("t") or new_e != state.get("e") or new_d != state.get("d"):
        fs.s.patch(f"{fs.base}/private/communityTranslate", json={"fields": {"t": {"timestampValue": new_t}, "e": {"timestampValue": new_e},
                                                                             "d": {"timestampValue": new_d}}},
                   timeout=30).raise_for_status()
    return f"community translate: {done} translated, {translated} not in English, seconds after sending: {lags}" if done else "community translate: nothing new"


def watch(session):
    """Background thread for the whole sync job: a new post (communityMeta/last changes) is translated within seconds,
    and every 20 seconds a full check catches edits and anything missed. session() gives a fresh login (tokens last 1 hour)."""
    def loop():
        s = project = None; got = last = 0; seen = None
        while True:
            try:
                if time.time() - got > 2700:
                    s, project = session(); got = time.time()
                fs = pp.FS(s, project)
                meta = fs.get("communityMeta/last")
                if meta != seen or time.time() - last > 20:
                    # the chat watchdog first, so a message reaches the others as quickly as possible (community_moderate.py)
                    try:
                        import community_moderate
                        chk = community_moderate.run(s, project, _client(fs))
                        if "nothing new" not in chk and "no API key" not in chk:
                            print(chk, flush=True)
                    except Exception as e:
                        print("community check failed:", e, flush=True)
                    out = run(s, project)
                    seen, last = meta, time.time()
                    if "nothing new" not in out and "no API key" not in out:
                        print(out, flush=True)
            except Exception as e:
                print("community translate failed:", e, flush=True)
                time.sleep(10)
            time.sleep(2)
    threading.Thread(target=loop, daemon=True, name="community-translate").start()
