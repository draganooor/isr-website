"""An announcement of the residents' community chat also by email and/or Instagram (Dragan 21.12.2026).

After ISR posts in #announcements, the admin page asks "also by email / by Instagram / both / only in the chat"
(portal/community.js askAlsoSend) and writes announceOut/{message id} {email, ig}. This runs in the calendar sync loop:
- email: one mail to every resident login (access/: not a guest or preview login, not locked, not the test login),
  from the resident address (Trigger Email default sender residents@), in the language the DJ picked in Mission Control
  (the chat's own translation, community/announcements/msgs/{id}.tr, scripts/community_translate.py). Waits until the
  translations are there, at most 10 minutes, then sends the original to whoever has none.
- ig: a mail to ISR (info@) "INSTAGRAM RESIDENT-CHAT" with the text in English; the half-hourly Instagram DM round posts it
  into the Instagram resident group chat (/bereiche/instagram-dms.md) and answers nothing else on it.
Nothing personal is logged, only counts.
"""
import datetime as dt, html, json, re, secrets
import paypal_donations as pp

ISR = "info@ibizastardustradio.com"
SITE = "https://ibizastardustradio.com/"
WAIT = dt.timedelta(minutes=10)


def _when(v):
    if isinstance(v, dt.datetime):
        return v
    try:
        return dt.datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except Exception:
        return None


def _body(text):
    paras = [p for p in re.split(r"\n\s*\n", text.strip()) if p.strip()]
    inner = "".join(f'<p style="margin:0 0 14px">{html.escape(p).replace(chr(10), "<br>")}</p>' for p in paras)
    return (f'<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#222;max-width:560px">'
            f'{inner}<p style="margin:22px 0 4px"><a href="{SITE}resident/#community-announcements" style="color:#222">Mission Control</a></p>'
            f'<p style="margin:18px 0 0">Ibiza Stardust Radio</p></div>')


def run(s, project, dry=False):
    fs = pp.FS(s, project)
    r = s.get(f"{fs.base}/announceOut", params={"pageSize": 50}, timeout=30); r.raise_for_status()
    todo = []
    for d in r.json().get("documents", []):
        f = {k: pp._val(v) for k, v in d.get("fields", {}).items()}
        f["_id"] = d["name"].rsplit("/", 1)[1]
        if (f.get("email") and not f.get("emailDone")) or (f.get("ig") and not f.get("igDone")):
            todo.append(f)
    if not todo:
        return "announcements out: nothing new"
    now = dt.datetime.now(dt.timezone.utc)
    out = []
    for a in todo:
        m = fs.get(f"community/{a.get('ch') or 'announcements'}/msgs/{a['_id']}")
        if not m or not (m.get("text") or "").strip():
            if not dry:
                fs.set(f"announceOut/{a['_id']}", {"emailDone": now, "igDone": now, "note": "message gone"})
            continue
        text = m["text"]
        tr = m.get("tr") if isinstance(m.get("tr"), dict) and m.get("trSrc") == text else {}
        src = (m.get("trLang") or "").lower()
        ready = bool(tr) or now - (_when(a.get("t")) or now) > WAIT
        if not ready:
            out.append("waiting for translations"); continue

        if a.get("ig") and not a.get("igDone"):
            en = text if src in ("en", "") else (tr.get("en") or text)
            if not dry:
                fs.add("mail", {"to": ISR, "kind": "announce-ig", "t": now, "message": {
                    "subject": f"INSTAGRAM RESIDENT-CHAT: Ankündigung posten ({a['_id']})",
                    "text": "Bitte diese Ankündigung 1:1 in den Instagram-Resident-Gruppenchat posten (Browser 1):\n\n" + en,
                    "html": "<p>Bitte diese Ankündigung 1:1 in den Instagram-Resident-Gruppenchat posten (Browser 1):</p>" + _body(en)}})
                fs.set(f"announceOut/{a['_id']}", {"igDone": now})
            out.append("instagram: queued for the DM round")

        if a.get("email") and not a.get("emailDone"):
            sent, seen, tok, made = 0, set(), None, {}
            wid = secrets.token_urlsafe(18)  # one web version for everybody (all translations, nothing personal)
            if not dry:
                fs.web_mail(wid, "announce", json.dumps({"text": text, "src": src, "tr": tr, "site": SITE}, ensure_ascii=False))
            while True:
                q = s.get(f"{fs.base}/access", params={"pageSize": 300, **({"pageToken": tok} if tok else {})}, timeout=30); q.raise_for_status()
                j = q.json()
                for d in j.get("documents", []):
                    acc = {k: pp._val(v) for k, v in d.get("fields", {}).items()}
                    mail = (acc.get("email") or "").strip().lower()
                    if not mail or mail in seen or acc.get("disabled") or acc.get("test") or acc.get("role") in ("guest", "preview", "admin"):
                        continue
                    seen.add(mail)
                    lang = (acc.get("lang") or "en").lower()
                    if not dry:
                        if lang not in made:
                            made[lang] = pp.render("announce", text=text, src=src, tr={lang: tr[lang]} if tr.get(lang) else {}, site=SITE, lang=lang, webId=wid)
                        fs.add("mail", {"to": mail, "kind": "announce", "t": now, "message": made[lang]})
                    sent += 1
                tok = j.get("nextPageToken")
                if not tok:
                    break
            if not dry:
                fs.set(f"announceOut/{a['_id']}", {"emailDone": now, "emails": sent})
            out.append(f"email: {sent} resident(s)")
    return "announcements out: " + "; ".join(out)
