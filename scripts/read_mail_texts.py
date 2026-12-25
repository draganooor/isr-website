"""Temporary, read only: the mail texts saved on the admin page (config/guestMail, config/trackMail), to translate them."""
import json
from sync_calendar import session
from paypal_donations import FS
s, project = session()
fs = FS(s, project)
json.dump({k: fs.get("config/" + k) for k in ("guestMail", "trackMail")}, open("/tmp/lookup.json", "w"))
print("ok")
