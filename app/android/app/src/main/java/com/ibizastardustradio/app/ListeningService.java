package com.ibizastardustradio.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.support.v4.media.MediaBrowserCompat;
import android.support.v4.media.MediaDescriptionCompat;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.media.MediaBrowserServiceCompat;
import java.util.Collections;
import java.util.List;

/**
 * The radio player of the app. The stream plays here, natively, not in the web page, so the music keeps going when
 * the app opens another page (Mission Control, a DJ page; Dragan 21.12.2026), the screen is locked or another app is
 * open. Shows the "Now playing" notification with a Pause / Play button. Controlled by IsrAudioPlugin.
 * A media session (Dragan's test 26.12.2026: no way to stop it) puts the player into Android's media controls in the
 * notification panel and on the lock screen. Swiping the app away stops the radio (onTaskRemoved).
 * Android Auto (app 2.0.4, the Radio King app had it): as a MediaBrowserService the car shows one item,
 * "Ibiza Stardust Radio Live", and plays the live stream even when the app was not opened before.
 */
public class ListeningService extends MediaBrowserServiceCompat {
    static final String STREAM = "https://play.radioking.io/ibiza-stardust-radio-1"; // same as STREAM_URL in index.html
    static final String ROOT = "isr-root", LIVE = "isr-live";
    static final String CHANNEL = "isr-playing";
    static final String ACTION_PLAY = "play", ACTION_STOP = "stop", ACTION_TOGGLE = "toggle", ACTION_META = "meta";
    static final int ID = 7;

    static boolean playing = false;
    static String url = null, title = "Ibiza Stardust Radio", text = "Live";
    // cover of the current track (https URL from the page), shown in the player on the lock screen and in the panel
    static String cover = null;
    private static String coverLoaded = null;
    private static Bitmap coverArt = null;

    private MediaPlayer player;
    private WifiManager.WifiLock wifi;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private MediaSessionCompat session;

    @Override
    public void onCreate() {
        super.onCreate();
        session = new MediaSessionCompat(this, "ISRRadio");
        session.setCallback(new MediaSessionCompat.Callback() {
            @Override public void onPlay() { playFromCar(); }
            @Override public void onPlayFromMediaId(String mediaId, Bundle extras) { playFromCar(); }
            @Override public void onPause() { stop(); }
            @Override public void onStop() { stop(); }
        });
        session.setActive(true);
        setSessionToken(session.getSessionToken());
    }

    // play from the car or a media button: through onStartCommand, so the service runs in the foreground
    private void playFromCar() {
        if (url == null) url = STREAM;
        Intent i = new Intent(this, ListeningService.class).setAction(ACTION_PLAY);
        try { ContextCompat.startForegroundService(this, i); } catch (Exception e) { start(); }
    }

    @Override
    public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        return new BrowserRoot(ROOT, null);
    }

    @Override
    public void onLoadChildren(String parentId, Result<List<MediaBrowserCompat.MediaItem>> result) {
        if (!ROOT.equals(parentId)) { result.sendResult(Collections.emptyList()); return; }
        MediaDescriptionCompat live = new MediaDescriptionCompat.Builder().setMediaId(LIVE)
            .setTitle("Ibiza Stardust Radio Live").setSubtitle(playing ? title : "Live stream")
            .setIconUri(android.net.Uri.parse("android.resource://" + getPackageName() + "/" + R.mipmap.ic_launcher)).build();
        result.sendResult(Collections.singletonList(new MediaBrowserCompat.MediaItem(live, MediaBrowserCompat.MediaItem.FLAG_PLAYABLE)));
    }

    // the app was swiped away in the recent apps: the radio stops with it
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stop();
        super.onTaskRemoved(rootIntent);
    }

    // loads the cover once per URL in the background (max. 512 px), then refreshes notification + lock screen
    private void loadCover() {
        final String want = cover;
        if (want == null || want.equals(coverLoaded) || !want.startsWith("https://")) return;
        coverLoaded = want;
        new Thread(() -> {
            Bitmap b = null;
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(want).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(8000);
                try (java.io.InputStream in = c.getInputStream()) { b = BitmapFactory.decodeStream(in); }
                if (b != null && Math.max(b.getWidth(), b.getHeight()) > 512) {
                    float k = 512f / Math.max(b.getWidth(), b.getHeight());
                    b = Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * k), Math.round(b.getHeight() * k), true);
                }
            } catch (Exception ignored) {}
            final Bitmap art = b;
            new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                if (!want.equals(cover)) return;
                coverArt = art;
                if (playing) refresh();
            });
        }).start();
    }

    private void updateSession() {
        if (session == null) return;
        session.setMetadata(new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, text)
            .putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, coverArt)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, -1).build());
        session.setPlaybackState(new PlaybackStateCompat.Builder()
            .setActions(PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_STOP
                | PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID)
            .setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1f).build());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null ? intent.getAction() : ACTION_META;
        if (intent != null) {
            if (intent.getStringExtra("url") != null) url = intent.getStringExtra("url");
            if (intent.getStringExtra("title") != null) title = intent.getStringExtra("title");
            if (intent.getStringExtra("text") != null) text = intent.getStringExtra("text");
            if (intent.getStringExtra("cover") != null) cover = intent.getStringExtra("cover");
        }
        loadCover();
        if (ACTION_TOGGLE.equals(action)) action = playing ? ACTION_STOP : ACTION_PLAY;
        // a foreground service must show its notification right away
        ServiceCompat.startForeground(this, ID, build(), Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
        if (ACTION_PLAY.equals(action)) start();
        else if (ACTION_STOP.equals(action)) stop();
        else refresh();
        return START_NOT_STICKY;
    }

    private void start() {
        release();
        if (url == null) url = STREAM;
        audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        AudioAttributes attrs = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
        if (Build.VERSION.SDK_INT >= 26) {
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(attrs)
                .setOnAudioFocusChangeListener(change -> { if (change == AudioManager.AUDIOFOCUS_LOSS) stop(); }).build();
            audio.requestAudioFocus(focus);
        }
        player = new MediaPlayer();
        player.setAudioAttributes(attrs);
        player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
        wifi = ((WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "isr:radio");
        wifi.acquire();
        try {
            player.setDataSource(url + (url.contains("?") ? "&" : "?") + "t=" + System.currentTimeMillis());
            player.setOnPreparedListener(MediaPlayer::start);
            player.setOnErrorListener((mp, what, extra) -> { stop(); IsrAudioPlugin.sendError(); return true; });
            player.setOnCompletionListener(mp -> stop()); // a live stream only ends on a network break
            player.prepareAsync();
            playing = true;
        } catch (Exception e) {
            stop(); IsrAudioPlugin.sendError(); return;
        }
        refresh();
        IsrAudioPlugin.sendState();
    }

    private void stop() {
        release();
        playing = false;
        updateSession();
        IsrAudioPlugin.sendState();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void release() {
        if (player != null) { try { player.release(); } catch (Exception ignored) {} player = null; }
        if (wifi != null && wifi.isHeld()) wifi.release();
        if (audio != null && focus != null && Build.VERSION.SDK_INT >= 26) audio.abandonAudioFocusRequest(focus);
    }

    private void refresh() {
        updateSession();
        getSystemService(NotificationManager.class).notify(ID, build());
    }

    private Notification build() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Now playing", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        int imm = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), imm);
        PendingIntent toggle = PendingIntent.getService(this, 1,
            new Intent(this, ListeningService.class).setAction(ACTION_TOGGLE), imm);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_isr)
            .setContentTitle(title)
            .setContentText(text)
            .setLargeIcon(coverArt)
            .setContentIntent(open)
            .setOngoing(playing)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Pause" : "Play", toggle)
            .setDeleteIntent(PendingIntent.getService(this, 2, new Intent(this, ListeningService.class).setAction(ACTION_STOP), imm))
            .setStyle(new androidx.media.app.NotificationCompat.MediaStyle().setShowActionsInCompactView(0)
                .setMediaSession(session != null ? session.getSessionToken() : null))
            .build();
    }

    @Override
    public void onDestroy() {
        release();
        playing = false;
        if (session != null) { session.setActive(false); session.release(); session = null; }
        super.onDestroy();
    }
}
