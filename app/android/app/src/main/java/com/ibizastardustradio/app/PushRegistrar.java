package com.ibizastardustradio.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.util.Log;

import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.Scanner;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;

/**
 * Registers the device for ISR's push messages right after the app was installed as an update (MY_PACKAGE_REPLACED),
 * without the app being opened (Dragan 24.12.2026: most users of the old Radio King app rarely open it, but they
 * must still get the show pushes).
 *
 * Same entry as app-bridge.js writes when the app is opened: Firestore appDevices/{token} {token, platform, lang, tz, t},
 * written over the REST API after an anonymous Firebase login (firestore.rules: signedIn()). Also creates the
 * notification channel "isr-shows", which the pushes use. Errors are only logged: the page does the same again on
 * the first start of the app.
 */
public class PushRegistrar extends BroadcastReceiver {
    private static final String TAG = "ISRPush";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) return;
        final Context app = context.getApplicationContext();
        final PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                register(app);
            } catch (Exception e) {
                Log.w(TAG, "push registration after update failed", e);
            } finally {
                pending.finish();
            }
        }).start();
    }

    static void createChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel("isr-shows") != null) return;
        NotificationChannel ch = new NotificationChannel("isr-shows", "Shows", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Show reminders and news from Ibiza Stardust Radio");
        nm.createNotificationChannel(ch);
    }

    static void register(Context c) throws Exception {
        createChannel(c);
        String token = com.google.android.gms.tasks.Tasks.await(FirebaseMessaging.getInstance().getToken(), 20, TimeUnit.SECONDS);
        if (token == null || token.isEmpty()) return;
        String key = c.getString(c.getResources().getIdentifier("google_api_key", "string", c.getPackageName()));
        String project = c.getString(c.getResources().getIdentifier("project_id", "string", c.getPackageName()));

        // anonymous Firebase login (Identity Toolkit)
        JSONObject login = post(c, "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + key,
                new JSONObject().put("returnSecureToken", true), null);
        String idToken = login.getString("idToken");

        // appDevices/{token}, t = server time (the rules ask for request.time)
        String name = "projects/" + project + "/databases/(default)/documents/appDevices/" + token;
        String lang = Locale.getDefault().toLanguageTag();
        if (lang.length() > 12) lang = lang.substring(0, 12);
        String tz = TimeZone.getDefault().getID();
        if (tz.length() > 60) tz = tz.substring(0, 60);
        JSONObject fields = new JSONObject()
                .put("token", new JSONObject().put("stringValue", token))
                .put("platform", new JSONObject().put("stringValue", "android"))
                .put("lang", new JSONObject().put("stringValue", lang))
                .put("tz", new JSONObject().put("stringValue", tz));
        JSONObject write = new JSONObject()
                .put("update", new JSONObject().put("name", name).put("fields", fields))
                .put("updateTransforms", new JSONArray().put(new JSONObject().put("fieldPath", "t").put("setToServerValue", "REQUEST_TIME")));
        post(c, "https://firestore.googleapis.com/v1/projects/" + URLEncoder.encode(project, "UTF-8") + "/databases/(default)/documents:commit",
                new JSONObject().put("writes", new JSONArray().put(write)), idToken);
        Log.i(TAG, "device registered for pushes after update");
    }

    private static JSONObject post(Context c, String url, JSONObject body, String bearer) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(15000);
        h.setRequestMethod("POST");
        h.setDoOutput(true);
        h.setRequestProperty("Content-Type", "application/json");
        // in case the API key is restricted to this Android app
        h.setRequestProperty("X-Android-Package", c.getPackageName());
        String cert = certSha1(c);
        if (cert != null) h.setRequestProperty("X-Android-Cert", cert);
        if (bearer != null) h.setRequestProperty("Authorization", "Bearer " + bearer);
        try (OutputStream o = h.getOutputStream()) {
            o.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = h.getResponseCode();
        InputStream in = code < 400 ? h.getInputStream() : h.getErrorStream();
        String text = "";
        if (in != null) try (Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) { text = s.hasNext() ? s.next() : ""; }
        if (code >= 400) throw new Exception("HTTP " + code + ": " + (text.length() > 300 ? text.substring(0, 300) : text));
        return text.isEmpty() ? new JSONObject() : new JSONObject(text);
    }

    @SuppressWarnings("deprecation")
    private static String certSha1(Context c) {
        try {
            PackageInfo pi;
            Signature[] sigs;
            if (Build.VERSION.SDK_INT >= 28) {
                pi = c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                sigs = pi.signingInfo.getApkContentsSigners();
            } else {
                pi = c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
                sigs = pi.signatures;
            }
            if (sigs == null || sigs.length == 0) return null;
            byte[] d = MessageDigest.getInstance("SHA1").digest(sigs[0].toByteArray());
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02X", b));
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }
}
