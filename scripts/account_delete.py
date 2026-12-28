"""Requests to delete a Mission Control account (Dragan 26.12.2026, required by Google Play because the app has the login).

The resident taps "Request deletion" under Settings (resident/app.js deleteBox) -> deleteRequests/{uid}. This script
(calendar sync loop, every minute) mails ISR (info@) once per request: "KONTO LÖSCHEN: <name> (<email>)". Claude / ISR then
deletes the login (Firebase Auth + access/{uid}), the page, chat and direct messages, photos, push devices, and confirms by
email; shows already broadcast stay in the archive (Dragan's choice on the card, 26.12.2026). Requests by email go straight
to info@. Public page: /delete-account/.
"""
import datetime as dt, html
import paypal_donations as pp
from paypal_push import all_docs

ISR = "info@ibizastardustradio.com"


def run(s, project, dry=False):
    fs = pp.FS(s, project)
    new = [(k, d) for k, d in all_docs(fs, "deleteRequests") if not d.get("mailed")]
    if not new:
        return "account delete: nothing new"
    now = dt.datetime.now(dt.timezone.utc)
    for uid, d in new:
        name, email = str(d.get("name") or "?"), str(d.get("email") or "?")
        text = (f"Ein Mission-Control-Konto soll gelöscht werden (Antrag in den Einstellungen).\n\nName: {name}\nLogin-Mail: {email}\n"
                f"UID: {uid}\nAntrag: {d.get('t')}\n\nInnerhalb von 30 Tagen löschen (Login, Mail, Seite, Chat, Direktnachrichten, Fotos, "
                f"Push-Geräte; gesendete Shows bleiben im Archiv) und per Mail bestätigen.\n")
        if not dry:
            fs.add("mail", {"to": ISR, "kind": "account-delete", "t": now, "message": {
                "subject": f"KONTO LÖSCHEN: {name} ({email})", "text": text,
                "html": "<p>" + html.escape(text).replace("\n", "<br>") + "</p>"}})
            fs.set(f"deleteRequests/{uid}", {"mailed": now})
    return f"account delete: {len(new)} new request(s) mailed to ISR"
