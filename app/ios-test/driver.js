// Only for the simulator test (run.sh adds it to a copy of the website): plays the radio, changes the page, reports
// what the native player says to the local test server.
(function () {
  var log = function (step, x) { return fetch("/__log?" + encodeURIComponent(step + " " + JSON.stringify(x))).catch(function () {}); };
  var wait = function (s) { return new Promise(function (r) { setTimeout(r, s * 1000); }); };
  var shot = async function (name) { // ask run.sh for a screenshot and stay on this screen until it is taken
    await log("shot", name);
    for (var i = 0; i < 60; i++) { if ((await fetch("/__shot?" + name)).ok) return; await wait(2); }
  };
  var A = function () { return window.Capacitor.Plugins.IsrAudio || window.Capacitor.registerPlugin("IsrAudio"); };
  window.addEventListener("load", async function () {
    try {
      var home = !location.pathname.startsWith("/resident");
      await log("page", { path: location.pathname, platform: window.ISRApp && window.ISRApp.platform, audio: window.Capacitor.isPluginAvailable("IsrAudio") });
      if (home) {
        await wait(12); await shot("1-start"); document.querySelector("[data-play]").click();
        await wait(15); await log("home-playing", await A().state());
        await log("home-button", { site: window.ISRApp.sitePlaying && window.ISRApp.sitePlaying() });
        await shot("2-playing"); location.href = "/resident/";
      } else {
        await wait(8); await log("resident-playing", await A().state());
        await shot("3-mission-control"); await A().stop(); await log("resident-stopped", await A().state());
        await log("done", {});
      }
    } catch (e) { log("driver-error", String(e)); }
  });
})();
