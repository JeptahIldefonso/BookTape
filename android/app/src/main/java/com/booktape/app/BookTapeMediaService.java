package com.booktape.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class BookTapeMediaService extends Service {
    public interface MediaActionListener {
        void onMediaAction(String action, long seekPositionMs);
    }

    public static final String ACTION_UPDATE = "com.booktape.app.media.UPDATE";
    public static final String ACTION_TOGGLE_PLAY_PAUSE = "com.booktape.app.media.TOGGLE";
    public static final String ACTION_PLAY = "com.booktape.app.media.PLAY";
    public static final String ACTION_PAUSE = "com.booktape.app.media.PAUSE";
    public static final String ACTION_PREV = "com.booktape.app.media.PREV";
    public static final String ACTION_NEXT = "com.booktape.app.media.NEXT";
    public static final String ACTION_STOP = "com.booktape.app.media.STOP";
    public static final String EXTRA_PAYLOAD_JSON = "payloadJson";

    private static final String CHANNEL_ID = "booktape_media_playback";
    private static final int NOTIFICATION_ID = 4107;
    private static final int MAX_ARTWORK_BYTES = 2 * 1024 * 1024;
    private static volatile MediaActionListener actionListener;

    public static void setActionListener(MediaActionListener listener) {
        actionListener = listener;
    }

    private MediaSessionCompat mediaSession;
    private PowerManager.WakeLock wakeLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();

    private boolean currentPlaying = false;
    private String currentTitle = "BookTape";
    private String currentArtist = "Offline Player";
    private String currentAlbum = "BookTape";
    private long currentDurationMs = 0L;
    private long currentPositionMs = 0L;
    private float currentPlaybackRate = 1.0f;
    private String currentCoverUri = null;
    private Bitmap currentArtwork = null;
    private Bitmap fallbackArtwork = null;
    private boolean foregroundStarted = false;

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (
            focusChange == AudioManager.AUDIOFOCUS_LOSS ||
            focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
        ) {
            if (currentPlaying) {
                dispatchAction("pause", 0L);
            }
        }
    };

    private final BroadcastReceiver becomingNoisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction()) && currentPlaying) {
                dispatchAction("pause", 0L);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BookTape:MediaPlaybackWakeLock");
            wakeLock.setReferenceCounted(false);
        }

        fallbackArtwork = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);

        mediaSession = new MediaSessionCompat(this, "BookTapeMediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                dispatchAction("play", 0L);
            }

            @Override
            public void onPause() {
                dispatchAction("pause", 0L);
            }

            @Override
            public void onSkipToNext() {
                dispatchAction("next", 0L);
            }

            @Override
            public void onSkipToPrevious() {
                dispatchAction("prev", 0L);
            }

            @Override
            public void onSeekTo(long pos) {
                currentPositionMs = Math.max(0L, pos);
                updateMediaSessionStateAndNotification();
                dispatchAction("seekto", currentPositionMs);
            }

            @Override
            public void onStop() {
                handleStop();
            }
        });
        mediaSession.setActive(true);

        ContextCompat.registerReceiver(
            this,
            becomingNoisyReceiver,
            new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            updateMediaSessionStateAndNotification();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            handleStop();
            return START_NOT_STICKY;
        } else if (ACTION_PLAY.equals(action)) {
            dispatchAction("play", 0L);
            return START_STICKY;
        } else if (ACTION_PAUSE.equals(action)) {
            dispatchAction("pause", 0L);
            return START_STICKY;
        } else if (ACTION_TOGGLE_PLAY_PAUSE.equals(action)) {
            dispatchAction(currentPlaying ? "pause" : "play", 0L);
            return START_STICKY;
        } else if (ACTION_PREV.equals(action)) {
            dispatchAction("prev", 0L);
            return START_STICKY;
        } else if (ACTION_NEXT.equals(action)) {
            dispatchAction("next", 0L);
            return START_STICKY;
        }

        String payloadJson = intent.getStringExtra(EXTRA_PAYLOAD_JSON);
        if (payloadJson != null && !payloadJson.isEmpty()) {
            applyPayload(payloadJson);
        } else {
            updateMediaSessionStateAndNotification();
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (!currentPlaying) {
            handleStop();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        abandonAudioFocus();
        try {
            unregisterReceiver(becomingNoisyReceiver);
        } catch (Exception ignored) {
            // Receiver may not have been registered
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        artworkExecutor.shutdownNow();
        super.onDestroy();
    }

    private void dispatchAction(String action, long seekPositionMs) {
        MediaActionListener listener = actionListener;
        if (listener != null) {
            listener.onMediaAction(action, seekPositionMs);
        }
    }

    private void handleStop() {
        currentPlaying = false;
        releaseWakeLock();
        abandonAudioFocus();
        dispatchAction("stop", 0L);
        stopForegroundNotification();
        stopSelf();
    }

    private void stopForegroundNotification() {
        foregroundStarted = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            //noinspection deprecation
            stopForeground(true);
        }
    }

    private void applyPayload(String payloadJson) {
        try {
            JSONObject obj = new JSONObject(payloadJson);
            currentPlaying = obj.optBoolean("isPlaying", false);
            currentTitle = obj.optString("title", "BookTape");
            currentArtist = obj.optString("artist", "Unknown Author");
            currentAlbum = obj.optString("album", currentTitle);
            currentDurationMs = Math.max(0L, obj.optLong("durationMs", 0L));
            currentPositionMs = Math.max(0L, obj.optLong("positionMs", 0L));
            double rate = obj.optDouble("playbackRate", 1.0);
            currentPlaybackRate = rate > 0.1 && rate <= 4.0 ? (float) rate : 1.0f;

            String nextCover = obj.isNull("coverUri") ? null : obj.optString("coverUri", "");
            if (nextCover != null && nextCover.trim().isEmpty()) {
                nextCover = null;
            }

            if (currentPlaying) {
                requestAudioFocus();
                acquireWakeLock();
            } else {
                releaseWakeLock();
            }

            boolean coverChanged = (nextCover == null && currentCoverUri != null) ||
                (nextCover != null && !nextCover.equals(currentCoverUri));
            if (coverChanged) {
                currentCoverUri = nextCover;
                currentArtwork = null;
                if (nextCover != null) {
                    loadArtworkAsync(nextCover);
                }
            }
        } catch (Exception ignored) {
            // Keep existing metadata if JSON malformed
        }

        updateMediaSessionStateAndNotification();
    }

    private void updateMediaSessionStateAndNotification() {
        if (mediaSession == null) return;

        Bitmap art = currentArtwork != null ? currentArtwork : fallbackArtwork;
        MediaMetadataCompat.Builder meta = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, currentAlbum)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, currentDurationMs);
        if (art != null) {
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, art);
        }
        mediaSession.setMetadata(meta.build());

        long actions = PlaybackStateCompat.ACTION_PLAY |
            PlaybackStateCompat.ACTION_PAUSE |
            PlaybackStateCompat.ACTION_PLAY_PAUSE |
            PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS |
            PlaybackStateCompat.ACTION_SKIP_TO_NEXT |
            PlaybackStateCompat.ACTION_SEEK_TO |
            PlaybackStateCompat.ACTION_STOP;

        int pbState = currentPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED;
        float speed = currentPlaying ? currentPlaybackRate : 0.0f;
        PlaybackStateCompat stateCompat = new PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(pbState, currentPositionMs, speed, SystemClock.elapsedRealtime())
            .build();
        mediaSession.setPlaybackState(stateCompat);
        mediaSession.setActive(true);

        Notification notification = buildNotification(art);
        if (!foregroundStarted || currentPlaying) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    );
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
                foregroundStarted = true;
            } catch (Exception err) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.notify(NOTIFICATION_ID, notification);
                }
            }
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_DETACH);
            } else {
                //noinspection deprecation
                stopForeground(false);
            }
            foregroundStarted = false;
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notification);
            }
        }
    }

    private Notification buildNotification(Bitmap largeIcon) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevIntent = servicePendingIntent(1, ACTION_PREV);
        PendingIntent toggleIntent = servicePendingIntent(2, ACTION_TOGGLE_PLAY_PAUSE);
        PendingIntent nextIntent = servicePendingIntent(3, ACTION_NEXT);
        PendingIntent stopIntent = servicePendingIntent(4, ACTION_STOP);

        int toggleIcon = currentPlaying
            ? android.R.drawable.ic_media_pause
            : android.R.drawable.ic_media_play;
        String toggleLabel = currentPlaying ? "Pause" : "Play";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setLargeIcon(largeIcon)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum)
            .setContentIntent(contentIntent)
            .setDeleteIntent(stopIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setOngoing(currentPlaying)
            .addAction(android.R.drawable.ic_media_previous, "Previous", prevIntent)
            .addAction(toggleIcon, toggleLabel, toggleIntent)
            .addAction(android.R.drawable.ic_media_next, "Next", nextIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Close", stopIntent)
            .setStyle(
                new androidx.media.app.NotificationCompat.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
                    .setShowCancelButton(true)
                    .setCancelButtonIntent(stopIntent)
            );

        return builder.build();
    }

    private PendingIntent servicePendingIntent(int requestCode, String action) {
        Intent intent = new Intent(this, BookTapeMediaService.class);
        intent.setAction(action);
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Media Playback",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Playback controls and lock-screen media session");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void loadArtworkAsync(final String coverUri) {
        artworkExecutor.execute(() -> {
            Bitmap loaded = null;
            try {
                if (coverUri.startsWith("data:image/")) {
                    int comma = coverUri.indexOf(',');
                    if (comma > 0) {
                        byte[] decoded = Base64.decode(coverUri.substring(comma + 1), Base64.DEFAULT);
                        loaded = decodeSampledBitmap(decoded, 512);
                    }
                } else if (coverUri.contains("/_capacitor_file_/")) {
                    int idx = coverUri.indexOf("/_capacitor_file_/");
                    String rawPath = coverUri.substring(idx + "/_capacitor_file_".length());
                    File filesCanonical = getFilesDir().getCanonicalFile();
                    File cacheCanonical = getCacheDir().getCanonicalFile();
                    File target = new File(rawPath).getCanonicalFile();
                    if (
                        target.exists() &&
                        (target.getPath().startsWith(filesCanonical.getPath() + File.separator) ||
                            target.getPath().startsWith(cacheCanonical.getPath() + File.separator))
                    ) {
                        BitmapFactory.Options opts = new BitmapFactory.Options();
                        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                        loaded = BitmapFactory.decodeFile(target.getAbsolutePath(), opts);
                    }
                } else if (
                    coverUri.toLowerCase(Locale.ROOT).startsWith("https://") &&
                    !coverUri.toLowerCase(Locale.ROOT).startsWith("https://localhost")
                ) {
                    byte[] bytes = fetchHttpsBytes(coverUri);
                    if (bytes != null) {
                        loaded = decodeSampledBitmap(bytes, 512);
                    }
                }
            } catch (Exception ignored) {
                loaded = null;
            }

            if (loaded != null) {
                final Bitmap finalArt = loaded;
                mainHandler.post(() -> {
                    if (coverUri.equals(currentCoverUri)) {
                        currentArtwork = finalArt;
                        updateMediaSessionStateAndNotification();
                    } else {
                        finalArt.recycle();
                    }
                });
            }
        });
    }

    private static Bitmap decodeSampledBitmap(byte[] bytes, int maxDim) {
        if (bytes == null || bytes.length == 0) return null;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        int maxSide = Math.max(opts.outWidth, opts.outHeight);
        int sample = 1;
        while (maxSide / sample > maxDim * 2) {
            sample *= 2;
        }
        opts.inSampleSize = sample;
        opts.inJustDecodeBounds = false;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    }

    private static byte[] fetchHttpsBytes(String rawUrl) {
        HttpURLConnection conn = null;
        try {
            String currentUrl = rawUrl;
            for (int hop = 0; hop <= 3; hop++) {
                if (!currentUrl.toLowerCase(Locale.ROOT).startsWith("https://")) {
                    return null;
                }
                conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(15000);
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (loc == null || loc.trim().isEmpty()) return null;
                    currentUrl = new URL(new URL(currentUrl), loc.trim()).toString();
                    continue;
                }
                if (code < 200 || code >= 300) return null;
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (InputStream in = conn.getInputStream()) {
                    byte[] buf = new byte[8192];
                    int read;
                    int total = 0;
                    while ((read = in.read(buf)) != -1) {
                        total += read;
                        if (total > MAX_ARTWORK_BYTES) return null;
                        out.write(buf, 0, read);
                    }
                }
                return out.toByteArray();
            }
            return null;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void acquireWakeLock() {
        if (wakeLock != null && !wakeLock.isHeld()) {
            try {
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            } catch (Exception ignored) {
                // Ignore wake lock error
            }
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {
                // Ignore release error
            }
        }
    }

    private void requestAudioFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(focusChangeListener)
                    .build();
            }
            audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            //noinspection deprecation
            audioManager.requestAudioFocus(
                focusChangeListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            );
        }
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            }
        } else {
            //noinspection deprecation
            audioManager.abandonAudioFocus(focusChangeListener);
        }
    }
}
