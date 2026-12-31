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
// - Android: the radio plays in the native player IsrAudio (app/android/.../ListeningService.java): keeps playing in
//   the background and across pages, "Now playing" notification with Pause.
// - iPhone: the same native player IsrAudio (app/ios/App/App/IsrAudioPlugin.swift) with the lock screen player.
(function () {
  "use strict";
  var C = window.Capacitor;
  if (!C || !(C.isNativePlatform ? C.isNativePlatform() : C.isNative)) return;
  var platform = C.getPlatform ? C.getPlatform() : "app";
  var plugin = function (n) { return (C.Plugins && C.Plugins[n]) || (C.registerPlugin ? C.registerPlugin(n) : null); };
  var FM = plugin("FirebaseMessaging"), AUDIO = platform === "android" || (C.isPluginAvailable && C.isPluginAvailable("IsrAudio")) ? plugin("IsrAudio") : null;
  var SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  var KEY = "isr-app-token", SAVED = "isr-app-saved";
  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  document.documentElement.classList.add("isr-app", "isr-" + platform); // "isr-ios" / "isr-android"
  var css = document.createElement("style");
  css.textContent = ".isr-app #app,.isr-app a[href='#app'],.isr-app [data-app-store],.isr-app .app-btns{display:none!important}"
    // no grey tap box under buttons and links (Android WebView); keyboard focus stays visible (:focus-visible)
    + ".isr-app *{-webkit-tap-highlight-color:transparent}"
    // iPhone: no bigger text in landscape (it stayed bigger after turning back)
    + "html.isr-app{-webkit-text-size-adjust:100%;text-size-adjust:100%}"
    // Android WebView (older phones, Dragan's test 26.12.2026): the frosted glass (backdrop-filter) over the moving
    // header photos draws as grey/black boxes and leaves panels empty. In the app: plain tinted panels instead.
    + (platform === "android" ? ".isr-app *{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}"
      + ".isr-app .player{background:rgba(18,18,20,.74)!important}.isr-app .onpill{background:rgba(0,0,0,.6)!important}" : "")
    // iPhone: Apple allows digital purchases inside an app only through Apple's own payment (App Review Guidelines 3.1.1),
    // so buying push credits, the show archive, vouchers, residencies and donations stay on the website. What was bought there
    // works in the app (credits can be spent). The ISR Shop stays: real goods are allowed.
    + (platform === "ios" ? [
      "a[href*='patreon.com']", "a[href$='join/']", "[data-pvtiers]", "#previewTiers", "#peTiers",
      "#gbDonate", "#gbAsk p", "[data-ask=donate]", "#portal.guest [data-tab=archive]", "#portal p.rescredit", "#pushNudge",
      // these tabs stay and say that this isn't in the iPhone app (portal/ios-note.js); hidden as long as the notes aren't there
      ":is([data-tab=archive],[data-tab=gift],.guest [data-tab=push]):not(.ios-notes *)",
      "[data-panel=archive]>:not(.iosnote)", "[data-panel=gift]>:not(.iosnote)", ".guest [data-panel=push]>:not(.iosnote)",
      "#pushNoCred", "h3:has(+#pushPack)", "#pushPack", "#pushPP", "#pushWalletBox"
    ].map(function (x) { return ".isr-ios " + x + "{display:none!important}"; }).join("")
      // App Review Guidelines 5.3.2: a prize draw must say that Apple is not a sponsor (its rules stand in the wheel's own text)
      + ".isr-ios #wheelCard::after{content:'Apple is not a sponsor of this prize wheel and is not involved in it in any way.';display:block;margin-top:12px;font-size:13px;opacity:.65}" : "");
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
    var on = window.ISRApp.sitePlaying ? window.ISRApp.sitePlaying() : a && !a.paused;
    if (go && a && b && !on) b.click();
  }
  window.addEventListener("load", function () { setTimeout(autoplay, 600); });

  // The radio plays in the app's native player (Android ListeningService, iPhone IsrAudioPlugin.swift), not in the page, so it keeps playing when
  // the app opens another page such as Mission Control (Dragan 21.12.2026). The site's <audio id="audio"> stays the
  // remote control: its play() / pause() are routed to the native player, and a page opened while the radio plays
  // shows the player as playing.
  if (AUDIO) document.addEventListener("DOMContentLoaded", function () {
    var a = document.getElementById("audio");
    // Android TV (app 2.0.3+, state().tv): steered with the remote. A clear gold frame shows where the remote is, the
    // focused element scrolls into view, and the radio's play button gets the focus first (TV support 30.12.2026)
    AUDIO.state().then(function (st) {
      if (!st || !st.tv) return;
      document.documentElement.classList.add("isr-tv");
      var tv = document.createElement("style");
      tv.textContent = ".isr-tv :focus{outline:4px solid #d6b25e!important;outline-offset:3px!important;border-radius:6px}";
      document.head.appendChild(tv);
      document.addEventListener("focusin", function (e) {
        if (e.target && e.target.scrollIntoView) e.target.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      var b = document.querySelector("[data-play]");
      if (b) b.focus();
    }).catch(function () {});
    var txt = function (id) { var x = document.getElementById(id); return x ? x.textContent.trim() : ""; };
    // cover of the current track for the player on the lock screen (app 2.0.2+; older versions ignore it)
    var cover = function () { var c = document.getElementById("npCover"), m = c && /url\(["']?([^"')]+)/.exec(c.style.backgroundImage || ""); try { return m ? new URL(m[1], location.href).href : ""; } catch (e) { return ""; } };
    var info = function () { var o = { title: txt("npTitle") || "Ibiza Stardust Radio", text: txt("npArtist") || "Live" }, c = cover(); if (c) o.cover = c; return o; };
    var playBtn = function () { var b = document.querySelector("[data-play]"); if (b) b.click(); };
    var site = false, adopt = false; // site: the page shows "playing"; adopt: next play() only syncs the page
    var ended = function () { if (site) playBtn(); }; // stopped from the notification, or the stream broke
    AUDIO.addListener("state", function (st) {
      if (!st.playing) ended();
      // iPhone: started again from the lock screen, the headphones or after a phone call
      else if (platform === "ios" && a && window.ISRApp.sitePlaying && !site) { adopt = true; playBtn(); }
    });
    AUDIO.addListener("error", ended);
    if (!a) return; // a page without the player (Mission Control): the radio simply keeps playing
    // only with a native player that knows state() (app builds from 21.12.2026); older test builds keep the page's player
    AUDIO.state().then(function (st) { route(); if (st.playing && !site) { adopt = true; playBtn(); } }).catch(function () {});
    function route() {
    window.ISRApp.sitePlaying = function () { return site; };
    a.play = function () {
      site = true;
      if (adopt) { adopt = false; return Promise.resolve(); }
      var src = (a.getAttribute("src") || "").replace(/[?&]t=\d+$/, "");
      var o = info(); o.url = src;
      return AUDIO.play(o).then(function () {});
    };
    a.pause = function () { if (!site) return; site = false; AUDIO.stop().catch(function () {}); };
    a.load = function () {};
    var np = document.getElementById("npTitle");
    if (np) new MutationObserver(function () { if (site) AUDIO.update(info()).catch(function () {}); }).observe(np, { childList: true, characterData: true, subtree: true });
    var nc = document.getElementById("npCover");
    if (nc) new MutationObserver(function () { if (site) AUDIO.update(info()).catch(function () {}); }).observe(nc, { attributes: true, attributeFilter: ["style"] });
    }
  });
})();
