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
import android.app.ServiceInfo;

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
    private static final String CHANNEL = "lovan_uploads";
    private static final int NOTIFICATION_ID = 4172;
    private static final int PART_SIZE = 8 * 1024 * 1024;
    private static final String PREFS = "lovan_native_upload";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;

    @Override public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_CANCEL.equals(intent.getAction())) {
            cancelled = true;
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent == null || !ACTION_START.equals(intent.getAction())) return START_NOT_STICKY;
        cancelled = false;
        String name = displayName(intent.getStringExtra("uri"));
        startForegroundCompat(buildNotification("Preparing " + name, 0));
        saveState("uploading", 0, intent.getStringExtra("path"), "");
        executor.execute(() -> upload(intent));
        return START_NOT_STICKY;
    }

    private String displayName(String uri) {
        if (uri == null) return "video";
        return uri.substring(uri.lastIndexOf('/') + 1);
    }

    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else startForeground(NOTIFICATION_ID, notification);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "LOVAN uploads", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Progress of videos uploading to LOVAN");
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(String text, int progress) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL)
            : new Notification.Builder(this);
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pending = open == null ? null : PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        builder.setContentTitle("LOVAN video upload")
            .setContentText(text)
            .setSmallIcon(getApplicationInfo().icon)
            .setOngoing(progress < 100)
            .setOnlyAlertOnce(true)
            .setProgress(100, progress, false);
        if (pending != null) builder.setContentIntent(pending);
        return builder.build();
    }

    private void update(int progress, String message, String path) {
        saveState("uploading", progress, path, "");
        getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification(message, progress));
        Intent event = new Intent("site.lovan.app.NATIVE_UPLOAD_UPDATE");
        event.setPackage(getPackageName());
        event.putExtra("state", "uploading");
        event.putExtra("progress", progress);
        event.putExtra("path", path);
        sendBroadcast(event);
    }

    private void upload(Intent config) {
        String uriText = config.getStringExtra("uri");
        String baseUrl = config.getStringExtra("baseUrl");
        String token = config.getStringExtra("accessToken");
        String apikey = config.getStringExtra("apikey");
        String path = config.getStringExtra("path");
        String uploadId = config.getStringExtra("uploadId");
        String contentType = config.getStringExtra("contentType");
        long size = config.getLongExtra("size", -1);
        List<JSONObject> completed = new ArrayList<>();
        try {
            Uri uri = Uri.parse(uriText);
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
                JSONObject signed = postJson(baseUrl + "/api/native-upload", token, apikey, sign);
                JSONArray urls = signed.getJSONArray("urls");
                for (int i = 0; i < urls.length(); i++) {
                    checkCancelled();
                    JSONObject item = urls.getJSONObject(i);
                    int part = item.getInt("partNumber");
                    long offset = (long) (part - 1) * PART_SIZE;
                    int length = (int) Math.min(PART_SIZE, size - offset);
                    byte[] bytes = readRange(uri, offset, length);
                    String etag = putPart(item.getString("url"), bytes);
                    JSONObject done = new JSONObject();
                    done.put("partNumber", part);
                    done.put("etag", etag);
                    completed.add(done);
                    int pct = (int) Math.min(99, Math.round((offset + length) * 100.0 / size));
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
            postJson(baseUrl + "/api/native-upload", token, apikey, finish);
            saveState("complete", 100, path, "");
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification("Video uploaded successfully. Open LOVAN to add it to the catalogue.", 100));
            broadcast("complete", 100, path, "");
        } catch (Exception e) {
            String message = e.getMessage() == null ? "Upload failed" : e.getMessage();
            saveState("failed", 0, path, message);
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification("Upload failed: " + message, 0));
            broadcast("failed", 0, path, message);
        } finally {
            stopForeground(false);
            stopSelf();
        }
    }

    private byte[] readRange(Uri uri, long offset, int length) throws Exception {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new Exception("Cannot read the selected video file");
            long skipped = 0;
            while (skipped < offset) {
                long n = in.skip(offset - skipped);
                if (n <= 0) {
                    if (in.read() == -1) throw new Exception("Video file ended unexpectedly");
                    n = 1;
                }
                skipped += n;
            }
            byte[] bytes = new byte[length];
            int read = 0;
            while (read < length) {
                int n = in.read(bytes, read, length - read);
                if (n < 0) throw new Exception("Video file ended unexpectedly");
                read += n;
            }
            return bytes;
        }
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
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(30000);
            connection.setReadTimeout(60000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("apikey", apikey);
            byte[] bytes = body.toString().getBytes("UTF-8");
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            byte[] response = stream == null ? new byte[0] : stream.readAllBytes();
            String text = new String(response, "UTF-8");
            if (status < 200 || status >= 300) throw new Exception("LOVAN upload server error (" + status + "): " + text);
            return new JSONObject(text);
        } finally { connection.disconnect(); }
    }

    private void checkCancelled() throws Exception {
        if (cancelled) throw new Exception("Upload cancelled");
    }

    private void saveState(String state, int progress, String path, String error) {
        getSharedPreferences(PREFS, 0).edit()
            .putString("state", state).putInt("progress", progress)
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
