"""Push messages to the ISR app for iPhone and Android (app/, Capacitor + Firebase Cloud Messaging).

The website's pushes (scripts/notify_followers.py, scripts/community_push.py) go to two kinds of tokens:
- browser tokens: Web Push, the service worker push-sw.js writes the text
- app tokens (follows/{token}.app == true, or "app:<token>" in communityPush/{uid}.tokens): a native notification
  that iOS and Android show by themselves, even when the app is closed. app-bridge.js handles the tap:
  data.url opens that page of the site, data.play = "1" starts the radio.
"""

APP_PREFIX = "app:"


def is_app(tok):
    return isinstance(tok, str) and tok.startswith(APP_PREFIX)


def bare(tok):
    return tok[len(APP_PREFIX):] if is_app(tok) else tok


def message(tok, title, body, ttl=3600, url="/", play=False, tag="isr", data=None):
    """FCM v1 message for an app token: visible notification + data for the tap (all data values are strings)."""
    d = {k: str(v) for k, v in (data or {}).items() if v is not None and not isinstance(v, (dict, list))}
    d.update({"url": url or "/", "tag": tag})
    if play:
        d["play"] = "1"
    return {
        "token": bare(tok),
        "notification": {"title": title, "body": body},
        "data": d,
        "android": {"priority": "high", "ttl": f"{int(ttl)}s",
                    "notification": {"channel_id": "isr-shows", "tag": tag, "sound": "default"}},
        "apns": {"headers": {"apns-priority": "10", "apns-collapse-id": tag[:64]},
                 "payload": {"aps": {"sound": "default", "thread-id": tag[:64]}}},
    }
