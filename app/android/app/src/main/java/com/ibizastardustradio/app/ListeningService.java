package com.ibizastardustradio.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Keeps the app alive while the radio plays (screen off, other app open). The stream itself keeps playing in the
 * website's audio player; Android would otherwise stop the app in the background after a while.
 * Shows the "Now playing" notification with a Pause / Play button (sent back to the website by IsrAudioPlugin).
 */
public class ListeningService extends Service {
    static final String CHANNEL = "isr-playing";
    static final String ACTION_TOGGLE = "com.ibizastardustradio.app.TOGGLE";
    static final int ID = 7;
    static ListeningService running;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = this;
        if (intent != null && ACTION_TOGGLE.equals(intent.getAction())) {
            IsrAudioPlugin.sendToggle();
            return START_NOT_STICKY;
        }
        String title = intent != null && intent.getStringExtra("title") != null ? intent.getStringExtra("title") : "Ibiza Stardust Radio";
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "Live";
        boolean playing = intent == null || intent.getBooleanExtra("playing", true);
        Notification n = build(title, text, playing);
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0;
        ServiceCompat.startForeground(this, ID, n, type);
        return START_NOT_STICKY;
    }

    private Notification build(String title, String text, boolean playing) {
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
            .setContentIntent(open)
            .setOngoing(playing)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Pause" : "Play", toggle)
            .setStyle(new androidx.media.app.NotificationCompat.MediaStyle().setShowActionsInCompactView(0))
            .build();
    }

    @Override
    public void onDestroy() {
        running = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
