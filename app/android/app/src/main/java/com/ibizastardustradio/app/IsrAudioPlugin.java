package com.ibizastardustradio.app;

import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native radio player for the website (app-bridge.js), through window.Capacitor.Plugins.IsrAudio:
 *   play({ url, title, text })  start the stream in ListeningService (keeps playing across pages)
 *   stop()                      stop it
 *   update({ title, text })     new "Now playing" text
 *   state()                     { playing, url, tv } (tv = Android TV, app-bridge.js adds remote-control focus)
 * Events: "state" { playing } after every change (also from the notification button), "error" when the stream fails.
 */
@CapacitorPlugin(name = "IsrAudio")
public class IsrAudioPlugin extends Plugin {
    private static IsrAudioPlugin instance;
    private static boolean tv;

    @Override
    public void load() {
        instance = this;
        android.app.UiModeManager ui = (android.app.UiModeManager) getContext().getSystemService(android.content.Context.UI_MODE_SERVICE);
        tv = (ui != null && ui.getCurrentModeType() == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION)
            || getContext().getPackageManager().hasSystemFeature("android.software.leanback");
    }

    static JSObject now() {
        JSObject o = new JSObject();
        o.put("playing", ListeningService.playing);
        o.put("url", ListeningService.url);
        o.put("tv", tv);
        return o;
    }

    static void sendState() {
        if (instance != null) instance.notifyListeners("state", now());
    }

    static void sendError() {
        if (instance != null) instance.notifyListeners("error", new JSObject());
    }

    private void send(PluginCall call, String action) {
        Intent i = new Intent(getContext(), ListeningService.class).setAction(action);
        if (call.getString("url") != null) i.putExtra("url", call.getString("url"));
        if (call.getString("title") != null) i.putExtra("title", call.getString("title"));
        if (call.getString("text") != null) i.putExtra("text", call.getString("text"));
        if (call.getString("cover") != null) i.putExtra("cover", call.getString("cover"));
        try {
            ContextCompat.startForegroundService(getContext(), i);
        } catch (Exception e) { // Android may refuse a start while the app is in the background
            call.reject("player not available: " + e.getMessage());
            return;
        }
        call.resolve(now());
    }

    @PluginMethod
    public void play(PluginCall call) {
        send(call, ListeningService.ACTION_PLAY);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (!ListeningService.playing) { call.resolve(now()); return; }
        send(call, ListeningService.ACTION_STOP);
    }

    @PluginMethod
    public void update(PluginCall call) {
        if (!ListeningService.playing) { call.resolve(now()); return; }
        send(call, ListeningService.ACTION_META);
    }

    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(now());
    }
}
