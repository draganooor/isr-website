// Service worker for "Follow" push messages (see follow.js). Sent by scripts/notify_followers.py through
// Firebase Cloud Messaging as data only, so the text is written here with the listener's own time zone.
// data.kind = "week" (the shows of the coming days, sent once the week is fixed) or "live" (a show starts now);
// data.shows = JSON list of { n: DJ name, s: resident slug, t: start time (ISO) }.
// data.kind = "comm": community chat of the residents in Mission Control (scripts/community_push.py), with ready
// title/body in the resident's language plus url (/resident/#community-<channel>) and tag (one per channel).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

const fmt = (iso, o) => new Intl.DateTimeFormat(undefined, o).format(new Date(iso));
const TIME = { hour: "2-digit", minute: "2-digit" };

self.addEventListener("push", e => {
  let j = {};
  try { j = e.data ? e.data.json() : {}; } catch (err) {}
  const d = j.data || j, base = self.registration.scope;
  let shows = [];
  try { shows = JSON.parse(d.shows || "[]"); } catch (err) {}
  let title = "Ibiza Stardust Radio", body = "", url = base, tag = "isr";
  if (d.kind === "live" && shows[0]) {
    const s = shows[0], soon = Date.now() < new Date(s.t).getTime() - 60000;
    title = soon ? `${s.n} starts at ${fmt(s.t, TIME)}` : `${s.n} is live now`;
    body = "Tap to listen on Ibiza Stardust Radio.";
    tag = "live-" + s.s;
  } else if (d.kind === "week" && shows.length) {
    if (shows.length === 1) {
      const s = shows[0];
      title = `${s.n} plays this week`;
      body = `${fmt(s.t, { weekday: "long", day: "numeric", month: "long", ...TIME })} (your time) on Ibiza Stardust Radio. We'll remind you when it starts.`;
      url = base + "#dj-" + s.s;
    } else {
      title = "This week on Ibiza Stardust Radio";
      body = shows.map(s => `${s.n} · ${fmt(s.t, { weekday: "short", day: "numeric", ...TIME })}`).join("\n");
      url = base + "#schedule";
    }
    tag = "week-" + (d.week || "");
  } else if (d.title) {
    title = d.title; body = d.body || "";
    try { const u = new URL(d.url || "", base); if (d.url && u.origin === self.location.origin) url = u.href; } catch (err) {}
    if (d.tag) tag = d.tag;
  }
  else if (j.notification && j.notification.title) { title = j.notification.title; body = j.notification.body || ""; }
  e.waitUntil(self.registration.showNotification(title, { body, tag, renotify: d.kind === "comm", icon: base + "img/logo-512.png", badge: base + "img/favicon-64.png", data: { url } }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    // a window of the same page first (e.g. Mission Control for community messages), else any window of the site
    const path = new URL(url).pathname;
    const w = list.find(c => new URL(c.url).pathname === path) || list.find(c => c.url.startsWith(self.registration.scope));
    if (!w) return self.clients.openWindow(url);
    // a window that can't be sent to the address from here (iPhone): Mission Control gets a message and opens the chat
    // itself (resident/app.js), any other page gets a new window
    const tell = () => new URL(w.url).pathname === path ? w.postMessage({ isrOpen: url }) : self.clients.openWindow(url);
    return w.focus().then(c => (c && c.navigate ? c.navigate(url).catch(tell) : tell()));
  }));
});
