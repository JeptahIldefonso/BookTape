package com.booktape.app;

import android.Manifest;
import android.app.PendingIntent;
import android.app.RecoverableSecurityException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int DARK_BG = Color.parseColor("#121212");
    private static final int LIGHT_BG = Color.parseColor("#F4F3EF");
    private static final int MAX_TREE_DEPTH = 10;
    private static final int MAX_HTTP_TEXT_BYTES = 4 * 1024 * 1024;
    private static final int MAX_HTTP_REDIRECTS = 10;
    private static final String USER_AGENT = "BookTape/1.4 (Android; Offline Reader)";

    private static final Map<String, String> MEDIA_EXTENSIONS = new HashMap<>();
    static {
        MEDIA_EXTENSIONS.put(".mp3", "audio/mpeg");
        MEDIA_EXTENSIONS.put(".m4a", "audio/mp4");
        MEDIA_EXTENSIONS.put(".m4b", "audio/mp4");
        MEDIA_EXTENSIONS.put(".aac", "audio/aac");
        MEDIA_EXTENSIONS.put(".flac", "audio/flac");
        MEDIA_EXTENSIONS.put(".wav", "audio/wav");
        MEDIA_EXTENSIONS.put(".ogg", "audio/ogg");
        MEDIA_EXTENSIONS.put(".oga", "audio/ogg");
        MEDIA_EXTENSIONS.put(".opus", "audio/ogg");
        MEDIA_EXTENSIONS.put(".mp4", "video/mp4");
        MEDIA_EXTENSIONS.put(".m4v", "video/mp4");
        MEDIA_EXTENSIONS.put(".webm", "video/webm");
        MEDIA_EXTENSIONS.put(".zip", "application/zip");
    }

    private final ExecutorService scanExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService httpExecutor = Executors.newFixedThreadPool(3);
    private final Map<String, AtomicBoolean> activeDownloads = new ConcurrentHashMap<>();
    private final Map<String, PendingPublicExport> pendingExports = new ConcurrentHashMap<>();

    private static final class PendingPublicExport {
        final Uri mediaUri;
        final OutputStream out;
        PendingPublicExport(Uri mediaUri, OutputStream out) {
            this.mediaUri = mediaUri;
            this.out = out;
        }
    }
    private ActivityResultLauncher<Intent> folderPickerLauncher;
    private ActivityResultLauncher<String> audioPermissionLauncher;
    private ActivityResultLauncher<String> notificationPermissionLauncher;
    private ActivityResultLauncher<IntentSenderRequest> deleteMediaLauncher;
    private ActivityResultLauncher<String> deleteWritePermissionLauncher;
    private String pendingAudioScope = "all";
    private boolean askedNotificationPermission = false;
    private String pendingNotificationPayloadJson = null;
    private String pendingDeleteRequestId = null;
    private final List<Uri> pendingLegacyDeleteUris = new ArrayList<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        applySystemBarAppearance(false);

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(DARK_BG);
            ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                view.setPadding(
                    bars.left,
                    bars.top,
                    bars.right,
                    Math.max(bars.bottom, ime.bottom)
                );
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(content);
        }

        folderPickerLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() != RESULT_OK || result.getData() == null) {
                    emitScanResult("folder", false, new JSONArray(), "Cancelled");
                    return;
                }
                Uri treeUri = result.getData().getData();
                if (treeUri == null) {
                    emitScanResult("folder", false, new JSONArray(), "No folder selected");
                    return;
                }
                try {
                    getContentResolver().takePersistableUriPermission(
                        treeUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );
                } catch (Exception ignored) {
                    // Some providers grant temporary tree access without persistable flag
                }
                scanTreeInBackground(treeUri);
            }
        );

        audioPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                if (Boolean.TRUE.equals(granted)) {
                    scanDeviceAudioInBackground(pendingAudioScope);
                } else {
                    emitScanResult(
                        "device",
                        false,
                        new JSONArray(),
                        "Storage audio permission denied. Allow Music & Audio permission in Android Settings to scan device music."
                    );
                }
            }
        );

        notificationPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                String queued = pendingNotificationPayloadJson;
                pendingNotificationPayloadJson = null;
                if (Boolean.TRUE.equals(granted) && queued != null) {
                    startOrUpdateMediaService(queued);
                }
            }
        );

        deleteMediaLauncher = registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                String reqId = pendingDeleteRequestId;
                pendingDeleteRequestId = null;
                pendingLegacyDeleteUris.clear();
                if (reqId == null) return;
                if (result.getResultCode() == RESULT_OK) {
                    emitDeleteResult(reqId, true, false, null);
                } else {
                    emitDeleteResult(
                        reqId,
                        false,
                        true,
                        "Permission to delete this file from phone storage was denied."
                    );
                }
            }
        );

        deleteWritePermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                String reqId = pendingDeleteRequestId;
                List<Uri> uris = new ArrayList<>(pendingLegacyDeleteUris);
                pendingDeleteRequestId = null;
                pendingLegacyDeleteUris.clear();
                if (reqId == null) return;
                if (!Boolean.TRUE.equals(granted)) {
                    emitDeleteResult(
                        reqId,
                        false,
                        true,
                        "Storage write permission denied. Allow storage access to delete this file."
                    );
                    return;
                }
                executeDeleteUrisDirect(reqId, uris);
            }
        );

        BookTapeMediaService.setActionListener((action, seekPositionMs) -> {
            try {
                JSONObject payload = new JSONObject();
                payload.put("action", action);
                payload.put("seekPositionMs", seekPositionMs);
                emitWindowJsonCallback("__onBookTapeNativeMediaAction", payload);
            } catch (Exception ignored) {
                // Ignore JSON error
            }
        });

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            getBridge().getWebView().addJavascriptInterface(new NativeBridge(), "BookTapeNative");
        }
    }

    @Override
    public void onDestroy() {
        BookTapeMediaService.setActionListener(null);
        if (isFinishing()) {
            try {
                stopService(new Intent(this, BookTapeMediaService.class));
            } catch (Exception ignored) {
                // Ignore stop failure
            }
        }
        for (AtomicBoolean flag : activeDownloads.values()) {
            flag.set(true);
        }
        activeDownloads.clear();
        scanExecutor.shutdownNow();
        httpExecutor.shutdownNow();
        super.onDestroy();
    }

    private void startOrUpdateMediaService(String payloadJson) {
        try {
            JSONObject obj = new JSONObject(payloadJson);
            boolean isPlaying = obj.optBoolean("isPlaying", false);
            if (isPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (
                    ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
                    PackageManager.PERMISSION_GRANTED
                ) {
                    if (!askedNotificationPermission && notificationPermissionLauncher != null) {
                        askedNotificationPermission = true;
                        pendingNotificationPayloadJson = payloadJson;
                        runOnUiThread(() ->
                            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        );
                    }
                }
            }

            Intent intent = new Intent(this, BookTapeMediaService.class);
            intent.setAction(BookTapeMediaService.ACTION_UPDATE);
            intent.putExtra(BookTapeMediaService.EXTRA_PAYLOAD_JSON, payloadJson);
            if (isPlaying) {
                ContextCompat.startForegroundService(this, intent);
            } else {
                startService(intent);
            }
        } catch (Exception ignored) {
            // Do not crash playback if OS blocks background notification start
        }
    }

    private void applySystemBarAppearance(boolean isLight) {
        int color = isLight ? LIGHT_BG : DARK_BG;
        Window window = getWindow();
        window.getDecorView().setBackgroundColor(color);
        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(color);
        }
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(isLight);
            controller.setAppearanceLightNavigationBars(isLight);
        }
    }

    private String requiredAudioPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return Manifest.permission.READ_MEDIA_AUDIO;
        }
        return Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    private void emitScanResult(String source, boolean ok, JSONArray items, String message) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("source", source);
            payload.put("ok", ok);
            payload.put("items", items);
            if (message != null) {
                payload.put("message", message);
            }
            String js = "window.__onBookTapeNativeScan && window.__onBookTapeNativeScan(" +
                JSONObject.quote(payload.toString()) + ");";
            runOnUiThread(() -> {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(js, null);
                }
            });
        } catch (Exception ignored) {
            // Ignore serialization failure during teardown
        }
    }

    private void emitDeleteResult(String requestId, boolean ok, boolean cancelled, String message) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("requestId", requestId);
            payload.put("ok", ok);
            payload.put("cancelled", cancelled);
            if (message != null) {
                payload.put("message", message);
            }
            emitWindowJsonCallback("__onBookTapeNativeDelete", payload);
        } catch (Exception ignored) {
            // Ignore serialization failure during teardown
        }
    }

    private static String extractRawContentUriOrNull(String rawUrlOrUri) {
        if (rawUrlOrUri == null) return null;
        String trimmed = rawUrlOrUri.trim();
        if (trimmed.startsWith("content://")) {
            return trimmed;
        }
        if (trimmed.contains("/_capacitor_content_/")) {
            int idx = trimmed.indexOf("/_capacitor_content_/");
            String rem = trimmed.substring(idx + "/_capacitor_content_".length());
            if (rem.startsWith("content%3A") || rem.startsWith("content%253A")) {
                rem = Uri.decode(rem);
                if (rem.startsWith("content%3A")) {
                    rem = Uri.decode(rem);
                }
            }
            return rem.startsWith("content://")
                ? rem
                : "content://" + rem.replaceFirst("^/+", "");
        }
        return null;
    }

    private void executeDeleteDeviceMedia(String requestId, String urisJson) {
        httpExecutor.execute(() -> {
            try {
                JSONArray arr = new JSONArray(urisJson == null ? "[]" : urisJson);
                List<Uri> mediaStoreUris = new ArrayList<>();
                List<Uri> documentUris = new ArrayList<>();
                List<File> appFiles = new ArrayList<>();

                for (int i = 0; i < arr.length(); i++) {
                    String raw = arr.optString(i, "").trim();
                    if (raw.isEmpty()) continue;

                    if (raw.contains("/_capacitor_file_/")) {
                        int idx = raw.indexOf("/_capacitor_file_/");
                        String localPath = Uri.decode(raw.substring(idx + "/_capacitor_file_".length()));
                        appFiles.add(new File(localPath));
                        continue;
                    }
                    if (raw.startsWith("/")) {
                        appFiles.add(new File(raw));
                        continue;
                    }

                    String contentStr = extractRawContentUriOrNull(raw);
                    if (contentStr == null) continue;
                    Uri parsed = Uri.parse(contentStr);
                    if (DocumentsContract.isDocumentUri(this, parsed)) {
                        documentUris.add(parsed);
                    } else {
                        mediaStoreUris.add(parsed);
                    }
                }

                for (File f : appFiles) {
                    if (f.exists() && !f.delete()) {
                        emitDeleteResult(
                            requestId,
                            false,
                            false,
                            "Unable to delete local audio file from phone storage."
                        );
                        return;
                    }
                }

                ContentResolver resolver = getContentResolver();
                for (Uri docUri : documentUris) {
                    try {
                        boolean deleted = DocumentsContract.deleteDocument(resolver, docUri);
                        if (!deleted) {
                            emitDeleteResult(
                                requestId,
                                false,
                                false,
                                "Android scoped storage blocked deleting this folder file. Delete it in your Files app."
                            );
                            return;
                        }
                    } catch (SecurityException secErr) {
                        emitDeleteResult(
                            requestId,
                            false,
                            false,
                            "Android scoped storage blocked deleting this folder file. Grant write access or remove it in Files."
                        );
                        return;
                    }
                }

                if (mediaStoreUris.isEmpty()) {
                    emitDeleteResult(requestId, true, false, null);
                    return;
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    PendingIntent pi = MediaStore.createDeleteRequest(resolver, mediaStoreUris);
                    runOnUiThread(() -> {
                        pendingDeleteRequestId = requestId;
                        pendingLegacyDeleteUris.clear();
                        pendingLegacyDeleteUris.addAll(mediaStoreUris);
                        deleteMediaLauncher.launch(
                            new IntentSenderRequest.Builder(pi.getIntentSender()).build()
                        );
                    });
                    return;
                }

                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    if (
                        ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        runOnUiThread(() -> {
                            pendingDeleteRequestId = requestId;
                            pendingLegacyDeleteUris.clear();
                            pendingLegacyDeleteUris.addAll(mediaStoreUris);
                            deleteWritePermissionLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE);
                        });
                        return;
                    }
                }

                executeDeleteUrisDirect(requestId, mediaStoreUris);
            } catch (Exception err) {
                emitDeleteResult(
                    requestId,
                    false,
                    false,
                    err.getMessage() != null
                        ? err.getMessage()
                        : "Unable to delete audio file from phone storage."
                );
            }
        });
    }

    private void executeDeleteUrisDirect(String requestId, List<Uri> mediaStoreUris) {
        httpExecutor.execute(() -> {
            ContentResolver resolver = getContentResolver();
            for (int idx = 0; idx < mediaStoreUris.size(); idx++) {
                Uri uri = mediaStoreUris.get(idx);
                try {
                    int rows = resolver.delete(uri, null, null);
                    if (rows <= 0) {
                        emitDeleteResult(
                            requestId,
                            false,
                            false,
                            "Phone storage did not allow deleting this file."
                        );
                        return;
                    }
                } catch (SecurityException sec) {
                    if (
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                        sec instanceof RecoverableSecurityException
                    ) {
                        RecoverableSecurityException rse = (RecoverableSecurityException) sec;
                        List<Uri> remaining = new ArrayList<>(mediaStoreUris.subList(idx, mediaStoreUris.size()));
                        runOnUiThread(() -> {
                            pendingDeleteRequestId = requestId;
                            pendingLegacyDeleteUris.clear();
                            pendingLegacyDeleteUris.addAll(remaining);
                            deleteMediaLauncher.launch(
                                new IntentSenderRequest.Builder(
                                    rse.getUserAction().getActionIntent().getIntentSender()
                                ).build()
                            );
                        });
                        return;
                    }
                    emitDeleteResult(
                        requestId,
                        false,
                        false,
                        "Storage permission required to delete this audio file."
                    );
                    return;
                }
            }
            emitDeleteResult(requestId, true, false, null);
        });
    }

    private void emitWindowJsonCallback(String globalFnName, JSONObject payload) {
        String js =
            "window." + globalFnName + " && window." + globalFnName + "(" +
            JSONObject.quote(payload.toString()) + ");";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private File ensureDeviceMediaCacheDir() {
        File dir = new File(getFilesDir(), "booktape_media_cache");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static String inferExtensionFromNameOrMime(String fileName, String mimeType) {
        if (fileName != null) {
            String ext = getExtensionLower(fileName);
            if (!ext.isEmpty() && MEDIA_EXTENSIONS.containsKey(ext)) {
                return ext;
            }
        }
        if (mimeType != null) {
            String lower = mimeType.toLowerCase(Locale.ROOT);
            if (lower.contains("flac")) return ".flac";
            if (lower.contains("wav")) return ".wav";
            if (lower.contains("aac")) return ".aac";
            if (lower.contains("mp4") || lower.contains("m4a")) return ".m4a";
            if (lower.contains("ogg") || lower.contains("opus")) return ".ogg";
            if (lower.contains("webm")) return ".webm";
        }
        return ".mp3";
    }

    private static String shortHashHex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8 && i < digest.length; i++) {
                sb.append(String.format(Locale.ROOT, "%02x", digest[i] & 0xff));
            }
            return sb.toString();
        } catch (Exception err) {
            return String.valueOf(Math.abs(input.hashCode()));
        }
    }

    private void trimDeviceMediaCache(File cacheDir, File keepFile) {
        File[] files = cacheDir.listFiles();
        if (files == null || files.length <= 16) return;
        Arrays.sort(files, Comparator.comparingLong(File::lastModified));
        long total = 0;
        for (File f : files) total += f.length();
        int remaining = files.length;
        for (File f : files) {
            if (remaining <= 16 && total <= 220L * 1024 * 1024) break;
            if (f.equals(keepFile) || f.getName().endsWith(".part")) continue;
            long len = f.length();
            if (f.delete()) {
                total -= len;
                remaining -= 1;
            }
        }
    }

    private void executeMaterializeDeviceMedia(
        String requestId,
        String rawUrlOrUri,
        String suggestedFileName
    ) {
        httpExecutor.execute(() -> {
            JSONObject payload = new JSONObject();
            try {
                payload.put("requestId", requestId);
                if (rawUrlOrUri == null || rawUrlOrUri.trim().isEmpty()) {
                    throw new IllegalArgumentException("File unavailable offline.");
                }
                String trimmed = rawUrlOrUri.trim();

                if (trimmed.contains("/_capacitor_file_/")) {
                    int idx = trimmed.indexOf("/_capacitor_file_/");
                    String localPath = Uri.decode(trimmed.substring(idx + "/_capacitor_file_".length()));
                    File file = new File(localPath);
                    if (file.exists() && file.canRead() && file.length() > 0) {
                        payload.put("ok", true);
                        payload.put("filePath", file.getAbsolutePath());
                        payload.put("mimeType", MEDIA_EXTENSIONS.getOrDefault(getExtensionLower(file.getName()), "audio/mpeg"));
                        emitWindowJsonCallback("__onBookTapeDeviceMediaResolved", payload);
                        return;
                    }
                }

                String contentUriStr = null;
                if (trimmed.startsWith("content://")) {
                    contentUriStr = trimmed;
                } else if (trimmed.contains("/_capacitor_content_/")) {
                    int idx = trimmed.indexOf("/_capacitor_content_/");
                    String rem = trimmed.substring(idx + "/_capacitor_content_".length());
                    if (rem.startsWith("content%3A") || rem.startsWith("content%253A")) {
                        rem = Uri.decode(rem);
                        if (rem.startsWith("content%3A")) {
                            rem = Uri.decode(rem);
                        }
                    }
                    contentUriStr = rem.startsWith("content://")
                        ? rem
                        : "content://" + rem.replaceFirst("^/+", "");
                }

                if (contentUriStr == null) {
                    throw new IllegalArgumentException("File unavailable offline.");
                }

                Uri uri = Uri.parse(contentUriStr);
                ContentResolver resolver = getContentResolver();
                String mimeType = resolver.getType(uri);
                if (mimeType == null || mimeType.trim().isEmpty()) {
                    mimeType = "audio/mpeg";
                }
                String ext = inferExtensionFromNameOrMime(suggestedFileName, mimeType);
                File cacheDir = ensureDeviceMediaCacheDir();
                File targetFile = new File(cacheDir, "dev_" + shortHashHex(contentUriStr) + ext);
                if (targetFile.exists() && targetFile.length() > 0) {
                    //noinspection ResultOfMethodCallIgnored
                    targetFile.setLastModified(System.currentTimeMillis());
                    payload.put("ok", true);
                    payload.put("filePath", targetFile.getAbsolutePath());
                    payload.put("mimeType", mimeType);
                    emitWindowJsonCallback("__onBookTapeDeviceMediaResolved", payload);
                    return;
                }

                File partFile = new File(cacheDir, targetFile.getName() + ".part");
                try (
                    InputStream in = resolver.openInputStream(uri);
                    FileOutputStream out = new FileOutputStream(partFile)
                ) {
                    if (in == null) {
                        throw new IllegalStateException("File unavailable offline.");
                    }
                    byte[] buf = new byte[32768];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                    }
                    out.flush();
                }

                if (!partFile.renameTo(targetFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    throw new IllegalStateException("File unavailable offline.");
                }
                trimDeviceMediaCache(cacheDir, targetFile);

                payload.put("ok", true);
                payload.put("filePath", targetFile.getAbsolutePath());
                payload.put("mimeType", mimeType);
            } catch (Exception err) {
                try {
                    payload.put("requestId", requestId);
                    payload.put("ok", false);
                    payload.put(
                        "error",
                        err.getMessage() != null && !err.getMessage().isEmpty()
                            ? err.getMessage()
                            : "File unavailable offline."
                    );
                } catch (Exception ignored) {
                    // Ignore JSON error
                }
            }
            emitWindowJsonCallback("__onBookTapeDeviceMediaResolved", payload);
        });
    }

    private File ensureDownloadsCacheDir() {
        File dir = new File(getFilesDir(), "booktape_downloads");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static String sanitizeDownloadName(String name) {
        String cleaned = (name == null ? "media.mp3" : name).replaceAll("[^a-zA-Z0-9._-]", "_");
        if (cleaned.isEmpty() || cleaned.startsWith(".")) {
            return "media_" + cleaned;
        }
        return cleaned;
    }

    private HttpURLConnection openHttpsConnection(
        String rawUrl,
        int connectTimeoutMs,
        int readTimeoutMs,
        boolean disableCompression
    ) throws Exception {
        if (rawUrl == null || !rawUrl.trim().toLowerCase(Locale.ROOT).startsWith("https://")) {
            throw new IllegalArgumentException("Only HTTPS URLs are permitted.");
        }
        String currentUrl = rawUrl.trim();
        for (int hop = 0; hop <= MAX_HTTP_REDIRECTS; hop++) {
            if (!currentUrl.toLowerCase(Locale.ROOT).startsWith("https://")) {
                throw new IllegalArgumentException("Redirect blocked: non-HTTPS target.");
            }
            HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            conn.setRequestProperty("Accept", "*/*");
            if (disableCompression) {
                conn.setRequestProperty("Accept-Encoding", "identity");
            }
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.trim().isEmpty()) {
                    throw new IllegalStateException("Redirect without Location header.");
                }
                URL next = new URL(new URL(currentUrl), loc.trim());
                currentUrl = next.toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Too many HTTP redirects.");
    }

    private void executeNativeHttpGet(String requestId, String rawUrl) {
        httpExecutor.execute(() -> {
            HttpURLConnection conn = null;
            JSONObject payload = new JSONObject();
            try {
                payload.put("requestId", requestId);
                conn = openHttpsConnection(rawUrl, 15000, 30000, false);
                int status = conn.getResponseCode();
                payload.put("status", status);
                payload.put("finalUrl", conn.getURL().toString());
                payload.put("contentType", conn.getContentType() != null ? conn.getContentType() : "");

                InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                if (stream != null) {
                    byte[] chunk = new byte[8192];
                    int read;
                    int total = 0;
                    while ((read = stream.read(chunk)) != -1) {
                        total += read;
                        if (total > MAX_HTTP_TEXT_BYTES) {
                            throw new IllegalStateException("Catalog response exceeded 4 MB limit.");
                        }
                        buffer.write(chunk, 0, read);
                    }
                    stream.close();
                }

                String text = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
                boolean ok = status >= 200 && status < 300;
                payload.put("ok", ok);
                payload.put("text", text);
                if (!ok) {
                    payload.put("error", "HTTP " + status);
                }
            } catch (Exception err) {
                try {
                    payload.put("requestId", requestId);
                    payload.put("ok", false);
                    payload.put("status", 0);
                    payload.put("text", "");
                    payload.put("error", err.getMessage() != null ? err.getMessage() : "Network error");
                } catch (Exception ignored) {
                    // Ignore JSON error
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
            emitWindowJsonCallback("__onBookTapeHttpResult", payload);
        });
    }

    private void executeNativeDownloadToCache(String downloadId, String rawUrl, String fileName) {
        AtomicBoolean cancelled = new AtomicBoolean(false);
        activeDownloads.put(downloadId, cancelled);

        httpExecutor.execute(() -> {
            HttpURLConnection conn = null;
            File cacheDir = ensureDownloadsCacheDir();
            String safeName = sanitizeDownloadName(fileName);
            String prefix = sanitizeDownloadName(downloadId);
            File finalFile = new File(cacheDir, prefix + "_" + safeName);
            File partFile = new File(cacheDir, prefix + "_" + safeName + ".part");
            JSONObject donePayload = new JSONObject();

            try {
                donePayload.put("downloadId", downloadId);
                conn = openHttpsConnection(rawUrl, 20000, 60000, true);
                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    throw new IllegalStateException("HTTP " + status + " downloading media file.");
                }

                long contentLength = conn.getContentLengthLong();
                String mimeType = conn.getContentType() != null ? conn.getContentType() : "audio/mpeg";
                int semi = mimeType.indexOf(';');
                if (semi > 0) mimeType = mimeType.substring(0, semi).trim();

                long totalWritten = 0;
                long lastProgressEmitMs = 0;

                try (
                    BufferedInputStream in = new BufferedInputStream(conn.getInputStream(), 16384);
                    FileOutputStream out = new FileOutputStream(partFile)
                ) {
                    byte[] buf = new byte[16384];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (cancelled.get() || Thread.currentThread().isInterrupted()) {
                            throw new IllegalStateException("Download cancelled");
                        }
                        out.write(buf, 0, read);
                        totalWritten += read;
                        long nowMs = System.currentTimeMillis();
                        if (nowMs - lastProgressEmitMs >= 180) {
                            lastProgressEmitMs = nowMs;
                            JSONObject prog = new JSONObject();
                            prog.put("downloadId", downloadId);
                            prog.put("bytesLoaded", totalWritten);
                            prog.put("totalBytes", contentLength);
                            emitWindowJsonCallback("__onBookTapeDownloadProgress", prog);
                        }
                    }
                    out.flush();
                }

                if (cancelled.get()) {
                    throw new IllegalStateException("Download cancelled");
                }
                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (!partFile.renameTo(finalFile)) {
                    throw new IllegalStateException("Failed to finalize cached download.");
                }

                donePayload.put("ok", true);
                donePayload.put("filePath", finalFile.getAbsolutePath());
                donePayload.put("sizeBytes", totalWritten);
                donePayload.put("mimeType", mimeType);
            } catch (Exception err) {
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }
                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                try {
                    donePayload.put("downloadId", downloadId);
                    donePayload.put("ok", false);
                    donePayload.put("error", err.getMessage() != null ? err.getMessage() : "Download failed");
                } catch (Exception ignored) {
                    // Ignore JSON error
                }
            } finally {
                activeDownloads.remove(downloadId);
                if (conn != null) conn.disconnect();
            }

            emitWindowJsonCallback("__onBookTapeDownloadDone", donePayload);
        });
    }

    private File ensureCoversDir() {
        File dir = new File(getFilesDir(), "booktape_covers");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private String cacheAlbumArtForAudioUri(Uri audioUri, String cacheKey) {
        File coversDir = ensureCoversDir();
        File targetFile = new File(coversDir, cacheKey + ".jpg");
        if (targetFile.exists() && targetFile.length() > 0) {
            return targetFile.getAbsolutePath();
        }

        Bitmap bmp = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                bmp = getContentResolver().loadThumbnail(audioUri, new Size(256, 256), null);
            }
        } catch (Exception ignored) {
            bmp = null;
        }

        if (bmp == null) {
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(this, audioUri);
                byte[] artBytes = mmr.getEmbeddedPicture();
                if (artBytes != null && artBytes.length > 0) {
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(artBytes, 0, artBytes.length, opts);
                    int maxSide = Math.max(opts.outWidth, opts.outHeight);
                    opts.inSampleSize = maxSide > 512 ? Math.max(1, maxSide / 256) : 1;
                    opts.inJustDecodeBounds = false;
                    bmp = BitmapFactory.decodeByteArray(artBytes, 0, artBytes.length, opts);
                }
            } catch (Exception ignored) {
                bmp = null;
            } finally {
                try {
                    mmr.release();
                } catch (Exception ignored) {
                    // Ignore release failure
                }
            }
        }

        if (bmp == null) {
            return null;
        }

        try (FileOutputStream out = new FileOutputStream(targetFile)) {
            bmp.compress(Bitmap.CompressFormat.JPEG, 82, out);
            return targetFile.getAbsolutePath();
        } catch (Exception ignored) {
            return null;
        } finally {
            bmp.recycle();
        }
    }

    private static String getExtensionLower(String name) {
        int dot = name.lastIndexOf('.');
        if (dot <= 0) return "";
        return name.substring(dot).toLowerCase(Locale.ROOT);
    }

    private static String stripExtension(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    private void scanTreeInBackground(Uri treeUri) {
        scanExecutor.execute(() -> {
            JSONArray out = new JSONArray();
            try {
                String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
                Set<String> visitedDocs = new HashSet<>();
                walkDocumentTree(treeUri, rootDocId, "", 0, visitedDocs, out);
                emitScanResult("folder", true, out, null);
            } catch (Exception err) {
                emitScanResult("folder", false, out, err.getMessage());
            }
        });
    }

    private void walkDocumentTree(
        Uri treeUri,
        String parentDocId,
        String prefixPath,
        int depth,
        Set<String> visitedDocs,
        JSONArray out
    ) {
        if (depth > MAX_TREE_DEPTH || visitedDocs.contains(parentDocId)) {
            return;
        }
        visitedDocs.add(parentDocId);

        ContentResolver resolver = getContentResolver();
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[] {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        };

        try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext()) {
                String docId = cursor.getString(0);
                String name = cursor.getString(1);
                String docMime = cursor.getString(2);
                long sizeBytes = cursor.isNull(3) ? 0L : cursor.getLong(3);

                if (docId == null || name == null || name.startsWith(".")) {
                    continue;
                }

                String relPath = prefixPath.isEmpty() ? name : (prefixPath + "/" + name);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(docMime)) {
                    walkDocumentTree(treeUri, docId, relPath, depth + 1, visitedDocs, out);
                    continue;
                }

                String ext = getExtensionLower(name);
                String mappedMime = MEDIA_EXTENSIONS.get(ext);
                if (mappedMime == null) {
                    continue;
                }

                Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                boolean isZip = ".zip".equals(ext);
                JSONObject item = new JSONObject();
                item.put("uri", fileUri.toString());
                item.put("fileName", name);
                item.put("relativePath", relPath);
                item.put("sizeBytes", Math.max(0L, sizeBytes));
                item.put("mimeType", mappedMime);
                item.put("isZip", isZip);

                if (!isZip && !".mp4".equals(ext) && !".m4v".equals(ext) && !".webm".equals(ext)) {
                    populateAudioMetadata(fileUri, name, item);
                }

                out.put(item);
            }
        } catch (Exception ignored) {
            // Skip unreadable folder entries safely
        }
    }

    private void populateAudioMetadata(Uri fileUri, String fileName, JSONObject target) {
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(this, fileUri);
            String title = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            String artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            if (artist == null || artist.trim().isEmpty()) {
                artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            }
            String album = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
            String yearStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR);
            String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);

            target.put(
                "title",
                title != null && !title.trim().isEmpty() ? title.trim() : stripExtension(fileName)
            );
            target.put(
                "artist",
                artist != null && !artist.trim().isEmpty() ? artist.trim() : "Unknown Author"
            );
            if (album != null && !album.trim().isEmpty()) {
                target.put("album", album.trim());
            }
            if (yearStr != null && yearStr.trim().length() >= 4) {
                try {
                    target.put("year", Integer.parseInt(yearStr.trim().substring(0, 4)));
                } catch (NumberFormatException ignored) {
                    // Ignore non-numeric year
                }
            }
            if (durStr != null) {
                try {
                    long ms = Long.parseLong(durStr.trim());
                    target.put("durationSec", Math.max(0L, Math.round(ms / 1000.0)));
                } catch (NumberFormatException ignored) {
                    target.put("durationSec", 0);
                }
            }

            byte[] pic = mmr.getEmbeddedPicture();
            if (pic != null && pic.length > 0) {
                String key = "doc_" + Math.abs((fileName + ":" + pic.length).hashCode());
                String coverPath = cacheAlbumArtForAudioUri(fileUri, key);
                if (coverPath != null) {
                    target.put("coverPath", coverPath);
                }
            }
        } catch (Exception ignored) {
            try {
                target.put("title", stripExtension(fileName));
                target.put("artist", "Unknown Author");
            } catch (Exception ignoredInner) {
                // Ignore
            }
        } finally {
            try {
                mmr.release();
            } catch (Exception ignored) {
                // Ignore release failure
            }
        }
    }

    private void scanDeviceAudioInBackground(String folderScope) {
        scanExecutor.execute(() -> {
            JSONArray out = new JSONArray();
            Map<Long, String> albumArtCache = new HashMap<>();

            try {
                ContentResolver resolver = getContentResolver();
                Uri collection = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
                    : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;

                String pathCol = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? MediaStore.Audio.Media.RELATIVE_PATH
                    : MediaStore.Audio.Media.DATA;

                String[] projection = new String[] {
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.DISPLAY_NAME,
                    MediaStore.Audio.Media.TITLE,
                    MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.ALBUM,
                    MediaStore.Audio.Media.YEAR,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.SIZE,
                    MediaStore.Audio.Media.MIME_TYPE,
                    MediaStore.Audio.Media.ALBUM_ID,
                    pathCol
                };

                try (Cursor cursor = resolver.query(
                    collection,
                    projection,
                    MediaStore.Audio.Media.SIZE + " > 0",
                    null,
                    MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC"
                )) {
                    if (cursor == null) {
                        emitScanResult("device", true, out, null);
                        return;
                    }

                    String scope = folderScope == null ? "all" : folderScope.toLowerCase(Locale.ROOT);
                    Set<Long> seenMediaIds = new HashSet<>();
                    Set<String> seenFileKeys = new HashSet<>();
                    while (cursor.moveToNext()) {
                        long id = cursor.getLong(0);
                        String displayName = cursor.getString(1);
                        String title = cursor.getString(2);
                        String artist = cursor.getString(3);
                        String album = cursor.getString(4);
                        int year = cursor.isNull(5) ? 0 : cursor.getInt(5);
                        long durationMs = cursor.isNull(6) ? 0L : cursor.getLong(6);
                        long sizeBytes = cursor.isNull(7) ? 0L : cursor.getLong(7);
                        String mime = cursor.getString(8);
                        long albumId = cursor.isNull(9) ? -1L : cursor.getLong(9);
                        String relOrDataPath = cursor.getString(10);

                        if (displayName == null) continue;
                        if (!seenMediaIds.add(id)) continue;
                        String fileKey = displayName.trim().toLowerCase(Locale.ROOT) + ":" + sizeBytes;
                        if (!seenFileKeys.add(fileKey)) continue;
                        String lowerPath = relOrDataPath == null
                            ? ""
                            : relOrDataPath.replace('\\', '/').toLowerCase(Locale.ROOT);

                        // Skip Android system alerts, ringtones, notifications, and tiny < 5s clips
                        if (
                            lowerPath.contains("/ringtones") ||
                            lowerPath.contains("ringtones/") ||
                            lowerPath.contains("/notifications") ||
                            lowerPath.contains("notifications/") ||
                            lowerPath.contains("/alarms") ||
                            lowerPath.contains("alarms/") ||
                            durationMs < 5000
                        ) {
                            continue;
                        }

                        if ("music".equals(scope) && !lowerPath.contains("music")) {
                            continue;
                        }
                        if ("downloads".equals(scope) && !lowerPath.contains("download")) {
                            continue;
                        }
                        if (
                            "audio".equals(scope) &&
                            !lowerPath.contains("audio") &&
                            !lowerPath.contains("music") &&
                            !lowerPath.contains("podcast") &&
                            !lowerPath.contains("recording")
                        ) {
                            continue;
                        }

                        Uri contentUri = ContentUris.withAppendedId(collection, id);
                        String ext = getExtensionLower(displayName);
                        String safeMime = (mime != null && !mime.isEmpty())
                            ? mime
                            : MEDIA_EXTENSIONS.getOrDefault(ext, "audio/mpeg");

                        String cleanTitle = (title != null && !title.trim().isEmpty())
                            ? title.trim()
                            : stripExtension(displayName);
                        String cleanArtist = (artist != null && !artist.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(artist.trim()))
                            ? artist.trim()
                            : "Unknown Author";

                        String coverPath = null;
                        if (albumId >= 0) {
                            if (albumArtCache.containsKey(albumId)) {
                                coverPath = albumArtCache.get(albumId);
                            } else {
                                coverPath = cacheAlbumArtForAudioUri(contentUri, "alb_" + albumId);
                                albumArtCache.put(albumId, coverPath);
                            }
                        }

                        JSONObject obj = new JSONObject();
                        obj.put("uri", contentUri.toString());
                        obj.put("fileName", displayName);
                        obj.put("relativePath", relOrDataPath != null ? relOrDataPath + displayName : displayName);
                        obj.put("sizeBytes", sizeBytes);
                        obj.put("mimeType", safeMime);
                        obj.put("isZip", false);
                        obj.put("title", cleanTitle);
                        obj.put("artist", cleanArtist);
                        if (album != null && !album.trim().isEmpty()) {
                            obj.put("album", album.trim());
                        }
                        if (year >= 1900) {
                            obj.put("year", year);
                        }
                        obj.put("durationSec", Math.max(1L, Math.round(durationMs / 1000.0)));
                        if (coverPath != null) {
                            obj.put("coverPath", coverPath);
                        }
                        out.put(obj);
                    }
                }
                emitScanResult("device", true, out, null);
            } catch (Exception err) {
                emitScanResult("device", false, out, err.getMessage());
            }
        });
    }

    private final class NativeBridge {
        @JavascriptInterface
        public void setLightTheme(final boolean isLight) {
            runOnUiThread(() -> applySystemBarAppearance(isLight));
        }

        @JavascriptInterface
        public boolean hasNativeMediaBridge() {
            return true;
        }

        @JavascriptInterface
        public boolean hasNativeHttpBridge() {
            return true;
        }

        @JavascriptInterface
        public void nativeHttpGet(final String requestId, final String url) {
            executeNativeHttpGet(requestId, url);
        }

        @JavascriptInterface
        public void nativeDownloadToCache(
            final String downloadId,
            final String url,
            final String fileName
        ) {
            executeNativeDownloadToCache(downloadId, url, fileName);
        }

        @JavascriptInterface
        public void cancelNativeDownload(final String downloadId) {
            AtomicBoolean flag = activeDownloads.get(downloadId);
            if (flag != null) {
                flag.set(true);
            }
        }

        @JavascriptInterface
        public void deleteNativeCacheFile(final String filePath) {
            if (filePath == null || filePath.trim().isEmpty()) return;
            try {
                File dir = ensureDownloadsCacheDir().getCanonicalFile();
                File target = new File(filePath).getCanonicalFile();
                if (target.getPath().startsWith(dir.getPath() + File.separator) && target.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    target.delete();
                }
            } catch (Exception ignored) {
                // Ignore cleanup failure
            }
        }

        @JavascriptInterface
        public boolean hasNativeDownloadsExport() {
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        }

        @JavascriptInterface
        public String beginPublicDownloadExport(
            final String exportId,
            final String fileName,
            final String mimeType
        ) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                return "ERR:Android 10+ required for MediaStore.Downloads";
            }
            try {
                String safeName = sanitizeDownloadName(fileName);
                String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
                    ? mimeType.trim()
                    : "audio/mpeg";
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                values.put(
                    MediaStore.Downloads.RELATIVE_PATH,
                    Environment.DIRECTORY_DOWNLOADS + "/BookTape"
                );
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                ContentResolver resolver = getContentResolver();
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    return "ERR:Unable to allocate Downloads file";
                }
                OutputStream out = resolver.openOutputStream(uri);
                if (out == null) {
                    resolver.delete(uri, null, null);
                    return "ERR:Unable to open Downloads output stream";
                }
                pendingExports.put(exportId, new PendingPublicExport(uri, out));
                return "OK";
            } catch (Exception err) {
                return "ERR:" + (err.getMessage() != null ? err.getMessage() : "Export failed");
            }
        }

        @JavascriptInterface
        public String appendPublicDownloadChunk(final String exportId, final String base64Chunk) {
            PendingPublicExport entry = pendingExports.get(exportId);
            if (entry == null) {
                return "ERR:Export session not found";
            }
            try {
                byte[] bytes = Base64.decode(base64Chunk, Base64.DEFAULT);
                entry.out.write(bytes);
                return "OK";
            } catch (Exception err) {
                return "ERR:" + (err.getMessage() != null ? err.getMessage() : "Chunk write failed");
            }
        }

        @JavascriptInterface
        public String finishPublicDownloadExport(final String exportId, final boolean commit) {
            PendingPublicExport entry = pendingExports.remove(exportId);
            if (entry == null) {
                return "ERR:Export session not found";
            }
            try {
                entry.out.flush();
                entry.out.close();
            } catch (Exception ignored) {
                // Continue cleanup
            }
            ContentResolver resolver = getContentResolver();
            if (!commit || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                try {
                    resolver.delete(entry.mediaUri, null, null);
                } catch (Exception ignored) {
                    // Ignore delete failure
                }
                return commit ? "ERR:Unsupported OS version" : "CANCELLED";
            }
            try {
                ContentValues done = new ContentValues();
                done.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(entry.mediaUri, done, null, null);
                return "OK";
            } catch (Exception err) {
                return "ERR:" + (err.getMessage() != null ? err.getMessage() : "Finalize failed");
            }
        }

        @JavascriptInterface
        public void openFolderPicker() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION |
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
                    Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
                );
                folderPickerLauncher.launch(intent);
            });
        }

        @JavascriptInterface
        public void scanDeviceAudio(final String scope) {
            pendingAudioScope = scope == null ? "all" : scope;
            String perm = requiredAudioPermission();
            if (ContextCompat.checkSelfPermission(MainActivity.this, perm) == PackageManager.PERMISSION_GRANTED) {
                scanDeviceAudioInBackground(pendingAudioScope);
            } else {
                runOnUiThread(() -> audioPermissionLauncher.launch(perm));
            }
        }

        @JavascriptInterface
        public void updateMediaPlaybackState(final String payloadJson) {
            if (payloadJson == null || payloadJson.trim().isEmpty()) return;
            runOnUiThread(() -> startOrUpdateMediaService(payloadJson));
        }

        @JavascriptInterface
        public void clearMediaNotification() {
            runOnUiThread(() -> {
                try {
                    stopService(new Intent(MainActivity.this, BookTapeMediaService.class));
                } catch (Exception ignored) {
                    // Ignore stop failure
                }
            });
        }

        @JavascriptInterface
        public void materializeDeviceMedia(
            final String requestId,
            final String urlOrUri,
            final String fileName
        ) {
            executeMaterializeDeviceMedia(requestId, urlOrUri, fileName);
        }

        @JavascriptInterface
        public boolean hasNativeDeleteBridge() {
            return true;
        }

        @JavascriptInterface
        public void deleteDeviceMedia(final String requestId, final String urisJson) {
            executeDeleteDeviceMedia(requestId, urisJson);
        }
    }
}
