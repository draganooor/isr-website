"""Translations of the posts in the residents' community chat (Dragan 19.12.2026: a post that is not in English gets a
translation in brackets in smaller grey type; then: "kannst du es für jeden in die Sprache übersetzen, die er für Mission
Control gewählt hat?"). Every post is translated into all Mission Control languages (portal/i18n.js LANGS); each resident
sees the one of the language they chose in Mission Control, unless the post is already in that language.
Runs in the calendar sync loop (scripts/sync_calendar.py) next to community_push.py, so a translation shows up within
a few minutes. Translations come from Claude (Anthropic API), never Google Translate (Dragan 13.12.).

The DJ's own text is never changed. The script only adds two fields to the message:
  tr     {language code: translation} for all Mission Control languages ({} = the post has no words, e.g. only emojis)
  trLang language of the post (ISO 639-1 code, "" when it has no words); nobody gets a translation into that language
  trSrc  the exact text that was translated. portal/community.js shows tr only while trSrc == text, so after the DJ
         edits the post the old translation disappears until the edited text is translated (picked up via "edited").

The Claude API key is entered on the admin page (tab Community, admin/translate.js) and read from Firestore
adminsecrets/anthropic (Dragan: no new secrets on GitHub). Without a key the script does nothing.
Model: Claude Haiku 5.5, plenty for translating short chat posts, about 0.2 cent per post for all 40 languages.
State: private/communityTranslate {t, e}: newest message time / edit time handled. The first run looks 7 days back,
so posts that are already in the chat get their translation too."""
import datetime as dt, json, re
import paypal_donations as pp

CHANNELS = ("announcements", "general", "collabs")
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
SCHEMA = {"type": "object", "properties": {"lang": {"type": "string"}, **{k: {"type": "string"} for k in LANGS}},
          "required": ["lang", *LANGS], "additionalProperties": False}


def _ts(v):
    try:
        return dt.datetime.fromisoformat(v.replace("Z", "+00:00")) if isinstance(v, str) else None
    except ValueError:
        return None


def changed(fs, ch, field, since):
    """Messages of one channel whose time (t) or edit time (edited) is after `since`."""
    q = {"structuredQuery": {"from": [{"collectionId": "msgs"}],
                             "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "GREATER_THAN", "value": {"timestampValue": since}}},
                             "orderBy": [{"field": {"fieldPath": field}, "direction": "ASCENDING"}], "limit": 200}}
    r = fs.s.post(f"{fs.base}/community/{ch}:runQuery", json=q, timeout=30); r.raise_for_status()
    out = []
    for d in r.json():
        doc = d.get("document")
        if not doc:
            continue
        m = {k: pp._val(v) for k, v in doc.get("fields", {}).items()}
        m["_path"] = f"community/{ch}/msgs/" + doc["name"].rsplit("/", 1)[1]
        m["_raw"] = (doc["fields"].get(field) or {}).get("timestampValue")
        if isinstance(m.get("text"), str) and m["_raw"]:
            out.append(m)
    return out


def translate(client, text):
    """(language of the post, {language code: translation}); ("", {}) when the post has no words."""
    if not re.search(r"[^\W\d_]{2,}", text):  # no words at all: emojis, numbers, punctuation
        return "", {}
    want = ", ".join(f"{k} = {v}" for k, v in LANGS.items())
    # streamed: a long post in 19 languages needs a high max_tokens, which the SDK only allows with streaming
    with client.messages.stream(
            model=MODEL, max_tokens=32000, system=SYSTEM,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            messages=[{"role": "user", "content": f"Languages: {want}\n\nPost:\n<post>\n{text}\n</post>"}]) as st:
        r = st.get_final_message()
    if r.stop_reason in ("refusal", "max_tokens"):
        raise RuntimeError(f"no translation ({r.stop_reason})")
    out = json.loads(next(b.text for b in r.content if b.type == "text"))
    lang = str(out.pop("lang", "")).lower()[:2]
    return lang, {k: v.strip() for k, v in out.items() if k in LANGS and isinstance(v, str) and v.strip()}


def save(fs, path, lang, tr, src):
    # currentDocument.exists: a message deleted in the meantime must not come back as an empty document
    params = [("updateMask.fieldPaths", f) for f in ("tr", "trLang", "trSrc")] + [("currentDocument.exists", "true")]
    fields = {"tr": {"mapValue": {"fields": {k: pp._enc(v) for k, v in tr.items()}}}, "trLang": pp._enc(lang), "trSrc": pp._enc(src)}
    r = fs.s.patch(f"{fs.base}/{path}", params=params, json={"fields": fields}, timeout=30)
    if r.status_code not in (404, 400):  # 404/400: the message was deleted
        r.raise_for_status()


def run(s, project):
    fs = pp.FS(s, project)
    key = str((fs.get("adminsecrets/anthropic") or {}).get("key") or "").strip()
    if not key:
        return "community translate: no API key yet (admin page, tab Community), skipped"
    import anthropic
    client = anthropic.Anthropic(api_key=key)
    state = fs.get("private/communityTranslate") or {}
    start = (dt.datetime.now(dt.timezone.utc) - BACKFILL).strftime("%Y-%m-%dT%H:%M:%SZ")
    since_t = state.get("t") if _ts(state.get("t")) else start
    since_e = state.get("e") if _ts(state.get("e")) else start
    done = translated = 0
    new_t, new_e = since_t, since_e
    for ch in CHANNELS:
        for field, since in (("t", since_t), ("edited", since_e)):
            for m in changed(fs, ch, field, since):
                if m.get("trSrc") != m["text"]:
                    lang, tr = translate(client, m["text"])  # an API error stops here; the state is not moved, so it is retried
                    save(fs, m["_path"], lang, tr, m["text"])
                    done += 1; translated += lang not in ("", "en")
                if field == "t" and _ts(m["_raw"]) > _ts(new_t):
                    new_t = m["_raw"]
                if field == "edited" and _ts(m["_raw"]) > _ts(new_e):
                    new_e = m["_raw"]
    if new_t != state.get("t") or new_e != state.get("e"):
        fs.s.patch(f"{fs.base}/private/communityTranslate", json={"fields": {"t": {"timestampValue": new_t}, "e": {"timestampValue": new_e}}},
                   timeout=30).raise_for_status()
    return f"community translate: {done} translated, {translated} not in English" if done else "community translate: nothing new"
