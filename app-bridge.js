// Bridge between the website and the ISR app for iPhone and Android (app/, a Capacitor shell that opens this site).
// Loaded as a classic script before the modules, so window.ISRApp exists when follow.js / Mission Control start.
// In a normal browser it does nothing (window.ISRApp stays undefined).
//
// In the app:
// - html gets the class "isr-app" (the "get the app" band and App Store / Google Play buttons hide themselves)
// - push messages are native (Firebase Cloud Messaging; on iPhone through Apple's push service), no service worker,
//   no "add to home screen". window.ISRApp.permission() asks once, window.ISRApp.token() gives the device's FCM token.
//   Every device is listed in Firestore appDevices/{token} (platform, language, time zone), the list the app-wide
//   pushes (paid DJ push messages, announcements) go to.
// - a tap on a push message opens data.url (same site only); data.play = "1" starts the radio right away
// - Android: while the radio plays, IsrAudio (app/android/.../ListeningService.java) keeps the app alive in the
//   background and shows "Now playing" with a Pause / Play button. iPhone: the lock screen player comes from
//   navigator.mediaSession, which index.html already fills.
(function () {
  "use strict";
  var C = window.Capacitor;
  if (!C || !(C.isNativePlatform ? C.isNativePlatform() : C.isNative)) return;
  var platform = C.getPlatform ? C.getPlatform() : "app";
  var plugin = function (n) { return (C.Plugins && C.Plugins[n]) || (C.registerPlugin ? C.registerPlugin(n) : null); };
  var FM = plugin("FirebaseMessaging"), AUDIO = platform === "android" ? plugin("IsrAudio") : null;
  var SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  var KEY = "isr-app-token", SAVED = "isr-app-saved";
  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  document.documentElement.classList.add("isr-app");
  var css = document.createElement("style");
  css.textContent = ".isr-app #app,.isr-app [data-app-store],.isr-app .app-btns{display:none!important}";
  document.head.appendChild(css);

  var tokenP = null;
  function permission() {
    return FM.checkPermissions().then(function (p) {
      if (p.receive === "granted" || p.receive === "denied") return p.receive;
      return FM.requestPermissions().then(function (r) { return r.receive; });
    });
  }
  function token() {
    return tokenP || (tokenP = FM.getToken().then(function (r) {
      var t = r && r.token;
      if (!t) throw new Error("no push token");
      ls.set(KEY, t); saveDevice(t);
      return t;
    }).catch(function (e) { tokenP = null; throw e; }));
  }

  // appDevices/{token}: every app install with notifications allowed (renewed once a day)
  function saveDevice(t) {
    if (ls.get(SAVED) === t + "|" + new Date().toDateString()) return;
    fetch("/chat-config.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (cfg) {
      return Promise.all(["app", "auth", "firestore"].map(function (m) { return import(SDK + "firebase-" + m + ".js"); })).then(function (M) {
        // own named Firebase app: its anonymous login never touches the Mission Control login of the page
        var app = M[0].getApps().some(function (x) { return x.name === "isr-app-bridge"; }) ? M[0].getApp("isr-app-bridge") : M[0].initializeApp(cfg.firebase, "isr-app-bridge");
        var auth = M[1].getAuth(app), fs = M[2];
        return (auth.currentUser ? Promise.resolve() : M[1].signInAnonymously(auth)).then(function () {
          var old = ls.get("isr-app-old-token"), db = fs.getFirestore(app);
          if (old && old !== t) fs.deleteDoc(fs.doc(db, "appDevices", old)).catch(function () {});
          return fs.setDoc(fs.doc(db, "appDevices", t), { token: t, platform: platform,
            lang: (navigator.language || "en").slice(0, 12),
            tz: (Intl.DateTimeFormat().resolvedOptions().timeZone || "").slice(0, 60), t: fs.serverTimestamp() });
        });
      });
    }).then(function () { ls.set(SAVED, t + "|" + new Date().toDateString()); ls.set("isr-app-old-token", t); })
      .catch(function (e) { console.warn("app device", e); });
  }

  window.ISRApp = { native: true, platform: platform, permission: permission, token: token };

  if (FM) {
    // Android: channel for show reminders (heads-up with sound); iPhone has no channels
    if (platform === "android" && FM.createChannel) FM.createChannel({ id: "isr-shows", name: "Shows", description: "Show reminders and news from Ibiza Stardust Radio", importance: 4, visibility: 1 }).catch(function () {});
    FM.addListener("tokenReceived", function (e) { if (e && e.token && e.token !== ls.get(KEY)) { tokenP = Promise.resolve(e.token); ls.set(KEY, e.token); saveDevice(e.token); } });
    FM.addListener("notificationActionPerformed", function (e) {
      var d = (e && e.notification && e.notification.data) || {};
      openFromPush(d);
    });
    // first start: ask once for notifications (the system dialog), afterwards keep the token fresh
    document.addEventListener("DOMContentLoaded", function () {
      setTimeout(function () {
        permission().then(function (p) { if (p === "granted") return token(); }).catch(function (e) { console.warn("push", e); });
      }, 1500);
    });
  }

  function openFromPush(d) {
    var url = location.origin + "/";
    try { if (d.url) { var u = new URL(d.url, location.origin); if (u.origin === location.origin) url = u.href; } } catch (e) {}
    if (d.play === "1") { try { sessionStorage.setItem("isr-autoplay", "1"); } catch (e) {} }
    if (url.split("#")[0] === location.href.split("#")[0]) { if (url.indexOf("#") > -1) location.hash = url.split("#")[1]; autoplay(); }
    else location.href = url;
  }
  function autoplay() {
    var go = false;
    try { go = sessionStorage.getItem("isr-autoplay") === "1"; sessionStorage.removeItem("isr-autoplay"); } catch (e) {}
    var a = document.getElementById("audio"), b = document.querySelector("[data-play]");
    if (go && a && b && a.paused) b.click();
  }
  window.addEventListener("load", function () { setTimeout(autoplay, 300); });

  // Android: background playback + "Now playing" notification, following the site's <audio id="audio">
  if (AUDIO) document.addEventListener("DOMContentLoaded", function () {
    var a = document.getElementById("audio");
    if (!a) return;
    var txt = function (id) { var x = document.getElementById(id); return x ? x.textContent.trim() : ""; };
    var info = function () { return { title: txt("npTitle") || "Ibiza Stardust Radio", text: txt("npArtist") || "Live" }; };
    var stopped = function () { return !a.getAttribute("src"); };
    a.addEventListener("playing", function () { AUDIO.playing(info()).catch(function () {}); });
    a.addEventListener("pause", function () { setTimeout(function () { (stopped() ? AUDIO.stopped() : AUDIO.paused(info())).catch(function () {}); }, 50); });
    var np = document.getElementById("npTitle");
    if (np) new MutationObserver(function () { if (!a.paused) AUDIO.playing(info()).catch(function () {}); }).observe(np, { childList: true, characterData: true, subtree: true });
    AUDIO.addListener("toggle", function () { var b = document.querySelector("[data-play]"); if (b) b.click(); });
  });
})();
