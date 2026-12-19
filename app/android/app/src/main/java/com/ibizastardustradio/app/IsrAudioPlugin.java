package com.ibizastardustradio.app;

import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Called by the website's player (app-bridge.js) through window.Capacitor.Plugins.IsrAudio:
 *   playing({ title, text })  radio plays: keep the app alive and show the "Now playing" notification
 *   paused({ title, text })   paused: notification with a Play button, the app may sleep again
 *   stopped()                 remove the notification
 * Event "toggle": the Pause / Play button in the notification was tapped.
 */
@CapacitorPlugin(name = "IsrAudio")
public class IsrAudioPlugin extends Plugin {
    private static IsrAudioPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    static void sendToggle() {
        if (instance != null) instance.notifyListeners("toggle", new JSObject());
    }

    private void show(PluginCall call, boolean playing) {
        Intent i = new Intent(getContext(), ListeningService.class)
            .putExtra("title", call.getString("title", "Ibiza Stardust Radio"))
            .putExtra("text", call.getString("text", "Live"))
            .putExtra("playing", playing);
        ContextCompat.startForegroundService(getContext(), i);
        call.resolve();
    }

    @PluginMethod
    public void playing(PluginCall call) {
        show(call, true);
    }

    @PluginMethod
    public void paused(PluginCall call) {
        show(call, false);
    }

    @PluginMethod
    public void stopped(PluginCall call) {
        getContext().stopService(new Intent(getContext(), ListeningService.class));
        call.resolve();
    }
}
