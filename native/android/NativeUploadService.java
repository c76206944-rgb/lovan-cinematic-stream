package site.lovan.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.ByteArrayOutputStream;
import android.content.pm.ServiceInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class NativeUploadService extends Service {
    public static final String ACTION_START = "site.lovan.app.UPLOAD_START";
    public static final String ACTION_CANCEL = "site.lovan.app.UPLOAD_CANCEL";
    public static final String ACTION_RESUME = "site.lovan.app.UPLOAD_RESUME";
    private static final String CHANNEL = "lovan_uploads";
    private static final int NOTIFICATION_ID = 4172;
    private static final int PART_SIZE = 8 * 1024 * 1024;
    private static final String PREFS = "lovan_native_upload";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;
    private volatile String activeAccessToken;
    private volatile String activeRefreshToken;
    private volatile String supabaseUrl;
    private volatile String apiKey;
    private PowerManager.WakeLock wakeLock;

    @Override public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_CANCEL.equals(intent.getAction())) {
            cancelled = true;
            String path = getSharedPreferences(PREFS, 0).getString("path", "");
            saveState("cancelled", 0, path, "Upload cancelled");
            clearConfig();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        Intent config = intent;
        boolean restarting = intent == null || ACTION_RESUME.equals(intent.getAction());
        if (restarting) config = restoreConfig();
        else if (intent != null && ACTION_START.equals(intent.getAction())) persistConfig(intent);
        else return START_NOT_STICKY;
        if (config == null) return START_NOT_STICKY;
        cancelled = false;
        String name = displayName(config.getStringExtra("uri"));
        startForegroundCompat(buildNotification(restarting ? "Resuming " + name : "Preparing " + name, 0));
        saveState("uploading", 0, config.getStringExtra("path"), "");
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LOVAN:BackgroundVideoUpload");
        if (!wakeLock.isHeld()) wakeLock.acquire(6L * 60L * 60L * 1000L);
        Intent uploadConfig = config;
        executor.execute(() -> upload(uploadConfig));
        return START_STICKY;
    }

    private void persistConfig(Intent intent) {
        android.content.SharedPreferences.Editor edit = getSharedPreferences(PREFS, 0).edit();
        edit.putString("config_uri", intent.getStringExtra("uri"));
        edit.putString("config_baseUrl", intent.getStringExtra("baseUrl"));
        edit.putString("config_accessToken", intent.getStringExtra("accessToken"));
        edit.putString("config_refreshToken", intent.getStringExtra("refreshToken"));
        edit.putString("config_supabaseUrl", intent.getStringExtra("supabaseUrl"));
        edit.putString("config_apikey", intent.getStringExtra("apikey"));
        edit.putString("config_path", intent.getStringExtra("path"));
        edit.putString("config_uploadId", intent.getStringExtra("uploadId"));
        edit.putLong("config_size", intent.getLongExtra("size", -1));
        edit.putString("config_contentType", intent.getStringExtra("contentType"));
        edit.apply();
    }

    private Intent restoreConfig() {
        android.content.SharedPreferences prefs = getSharedPreferences(PREFS, 0);
        String uri = prefs.getString("config_uri", null);
        if (uri == null) return null;
        Intent intent = new Intent(this, NativeUploadService.class);
        intent.putExtra("uri", uri);
        intent.putExtra("baseUrl", prefs.getString("config_baseUrl", ""));
        intent.putExtra("accessToken", prefs.getString("config_accessToken", ""));
        intent.putExtra("refreshToken", prefs.getString("config_refreshToken", ""));
        intent.putExtra("supabaseUrl", prefs.getString("config_supabaseUrl", ""));
        intent.putExtra("apikey", prefs.getString("config_apikey", ""));
        intent.putExtra("path", prefs.getString("config_path", ""));
        intent.putExtra("uploadId", prefs.getString("config_uploadId", ""));
        intent.putExtra("size", prefs.getLong("config_size", -1));
        intent.putExtra("contentType", prefs.getString("config_contentType", "video/mp4"));
        return intent;
    }

    private void clearConfig() {
        getSharedPreferences(PREFS, 0).edit()
            .remove("config_uri").remove("config_baseUrl").remove("config_accessToken")
            .remove("config_refreshToken").remove("config_supabaseUrl").remove("config_apikey")
            .remove("config_path").remove("config_uploadId").remove("config_size")
            .remove("config_contentType").apply();
    }

    private String displayName(String uri) {
        if (uri == null) return "video";
        return uri.substring(uri.lastIndexOf('/') + 1);
    }

    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTIFICATION_ID, notification);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "LOVAN uploads", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Progress of videos uploading to LOVAN");
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(String text, int progress) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pending = open == null ? null : PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        builder.setContentTitle("LOVAN video upload").setContentText(text).setSmallIcon(getApplicationInfo().icon)
            .setOngoing(progress < 100).setOnlyAlertOnce(true).setProgress(100, progress, false);
        if (pending != null) builder.setContentIntent(pending);
        return builder.build();
    }

    private void update(int progress, String message, String path) {
        saveState("uploading", progress, path, "");
        getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification(message, progress));
        broadcast("uploading", progress, path, "");
    }

    private void upload(Intent config) {
        String uriText = config.getStringExtra("uri");
        String baseUrl = config.getStringExtra("baseUrl");
        activeAccessToken = config.getStringExtra("accessToken");
        activeRefreshToken = config.getStringExtra("refreshToken");
        supabaseUrl = config.getStringExtra("supabaseUrl");
        apiKey = config.getStringExtra("apikey");
        String path = config.getStringExtra("path");
        String uploadId = config.getStringExtra("uploadId");
        long size = config.getLongExtra("size", -1);
        List<JSONObject> completed = new ArrayList<>();
        try (InputStream fileStream = getContentResolver().openInputStream(Uri.parse(uriText))) {
            if (fileStream == null) throw new Exception("Cannot read the selected video file");
            int count = (int) Math.ceil((double) size / PART_SIZE);
            for (int start = 1; start <= count; start += 50) {
                checkCancelled();
                JSONArray numbers = new JSONArray();
                int end = Math.min(count, start + 49);
                for (int n = start; n <= end; n++) numbers.put(n);
                JSONObject sign = new JSONObject();
                sign.put("action", "sign");
                sign.put("path", path);
                sign.put("uploadId", uploadId);
                sign.put("partNumbers", numbers);
                JSONObject signed = postJson(baseUrl + "/api/native-upload", activeAccessToken, apiKey, sign);
                JSONArray urls = signed.getJSONArray("urls");
                for (int i = 0; i < urls.length(); i++) {
                    checkCancelled();
                    JSONObject item = urls.getJSONObject(i);
                    int part = item.getInt("partNumber");
                    int length = (int) Math.min(PART_SIZE, size - ((long) (part - 1) * PART_SIZE));
                    byte[] bytes = readFully(fileStream, length);
                    String etag = putPart(item.getString("url"), bytes);
                    JSONObject done = new JSONObject();
                    done.put("partNumber", part);
                    done.put("etag", etag);
                    completed.add(done);
                    int pct = (int) Math.min(99, Math.round(((long) part * PART_SIZE > size ? size : (long) part * PART_SIZE) * 100.0 / size));
                    update(pct, "Uploading " + pct + "%", path);
                }
            }
            checkCancelled();
            JSONArray parts = new JSONArray();
            for (JSONObject part : completed) parts.put(part);
            JSONObject finish = new JSONObject();
            finish.put("action", "complete");
            finish.put("path", path);
            finish.put("uploadId", uploadId);
            finish.put("parts", parts);
            postJson(baseUrl + "/api/native-upload", activeAccessToken, apiKey, finish);
            saveState("complete", 100, path, "");
            clearConfig();
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID,
                buildNotification("Video uploaded successfully. Open LOVAN to add it to the catalogue.", 100));
            broadcast("complete", 100, path, "");
        } catch (Exception e) {
            String message = e.getMessage() == null ? "Upload failed" : e.getMessage();
            saveState("failed", 0, path, message);
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification("Upload failed: " + message, 0));
            broadcast("failed", 0, path, message);
        } finally {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
            wakeLock = null;
            stopForeground(false);
            stopSelf();
        }
    }

    private byte[] readFully(InputStream in, int length) throws Exception {
        byte[] bytes = new byte[length];
        int read = 0;
        while (read < length) {
            checkCancelled();
            int n = in.read(bytes, read, length - read);
            if (n < 0) throw new Exception("Video file ended before its recorded size");
            read += n;
        }
        return bytes;
    }

    private String putPart(String address, byte[] bytes) throws Exception {
        Exception last = null;
        for (int attempt = 0; attempt < 6; attempt++) {
            checkCancelled();
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(address).openConnection();
                connection.setRequestMethod("PUT");
                connection.setConnectTimeout(30000);
                connection.setReadTimeout(180000);
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bytes.length);
                connection.setRequestProperty("Content-Type", "application/octet-stream");
                try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
                int status = connection.getResponseCode();
                if (status >= 200 && status < 300) {
                    String etag = connection.getHeaderField("ETag");
                    if (etag == null || etag.isEmpty()) throw new Exception("Storage did not return an ETag. Check bucket CORS.");
                    return etag;
                }
                throw new Exception("Storage upload failed (" + status + ")");
            } catch (Exception e) {
                last = e;
                if (attempt < 5) Thread.sleep(Math.min(30000, 1000L << attempt));
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        throw last == null ? new Exception("Upload failed") : last;
    }

    private JSONObject postJson(String address, String token, String apikey, JSONObject body) throws Exception {
        return postJson(address, body, false);
    }

    private JSONObject postJson(String address, JSONObject body, boolean refreshed) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(30000);
            connection.setReadTimeout(60000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + activeAccessToken);
            connection.setRequestProperty("apikey", apiKey);
            byte[] bytes = body.toString().getBytes("UTF-8");
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            byte[] response = stream == null ? new byte[0] : readStream(stream);
            String text = new String(response, "UTF-8");
            if (status == 401 && !refreshed) {
                connection.disconnect();
                refreshSession();
                return postJson(address, body, true);
            }
            if (status < 200 || status >= 300) throw new Exception("LOVAN upload server error (" + status + "): " + text);
            return new JSONObject(text);
        } finally { connection.disconnect(); }
    }

    private byte[] readStream(InputStream stream) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = stream.read(buffer)) != -1) output.write(buffer, 0, count);
        return output.toByteArray();
    }

    private void refreshSession() throws Exception {
        if (activeRefreshToken == null || supabaseUrl == null || apiKey == null) throw new Exception("Your LOVAN session expired. Open the app and sign in again.");
        HttpURLConnection connection = (HttpURLConnection) new URL(supabaseUrl + "/auth/v1/token?grant_type=refresh_token").openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(30000);
            connection.setReadTimeout(30000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("apikey", apiKey);
            JSONObject payload = new JSONObject();
            payload.put("refresh_token", activeRefreshToken);
            byte[] bytes = payload.toString().getBytes("UTF-8");
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            String text = stream == null ? "" : new String(readStream(stream), "UTF-8");
            if (status < 200 || status >= 300) throw new Exception("Could not refresh upload session (" + status + "): " + text);
            JSONObject tokens = new JSONObject(text);
            activeAccessToken = tokens.getString("access_token");
            activeRefreshToken = tokens.getString("refresh_token");
            getSharedPreferences(PREFS, 0).edit().putString("config_accessToken", activeAccessToken).putString("config_refreshToken", activeRefreshToken).apply();
        } finally { connection.disconnect(); }
    }

    private void checkCancelled() throws Exception {
        if (cancelled) throw new Exception("Upload cancelled");
    }

    private void saveState(String state, int progress, String path, String error) {
        getSharedPreferences(PREFS, 0).edit().putString("state", state).putInt("progress", progress)
            .putString("path", path == null ? "" : path).putString("error", error == null ? "" : error).apply();
    }

    private void broadcast(String state, int progress, String path, String error) {
        Intent event = new Intent("site.lovan.app.NATIVE_UPLOAD_UPDATE");
        event.setPackage(getPackageName());
        event.putExtra("state", state);
        event.putExtra("progress", progress);
        event.putExtra("path", path);
        event.putExtra("error", error);
        sendBroadcast(event);
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
