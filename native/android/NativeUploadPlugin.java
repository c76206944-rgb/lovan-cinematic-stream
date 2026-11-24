package site.lovan.app;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.os.Build;

import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;
import android.Manifest;
import com.getcapacitor.JSObject;

@CapacitorPlugin(name = "NativeUpload", permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class NativeUploadPlugin extends Plugin {
    private BroadcastReceiver uploadReceiver;

    @Override
    public void load() {
        super.load();
        uploadReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                JSObject data = new JSObject();
                data.put("state", intent.getStringExtra("state"));
                data.put("progress", intent.getIntExtra("progress", 0));
                data.put("path", intent.getStringExtra("path"));
                data.put("error", intent.getStringExtra("error"));
                notifyListeners("uploadUpdate", data);
            }
        };
        IntentFilter filter = new IntentFilter("site.lovan.app.NATIVE_UPLOAD_UPDATE");
        if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(uploadReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else getContext().registerReceiver(uploadReceiver, filter);
    }

    @Override
    protected void handleOnDestroy() {
        if (uploadReceiver != null) {
            try { getContext().unregisterReceiver(uploadReceiver); } catch (Exception ignored) { }
            uploadReceiver = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            JSObject result = new JSObject(); result.put("granted", true); call.resolve(result); return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionResult");
    }

    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void pickVideo(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("video/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickVideoResult");
    }

    @ActivityCallback
    private void pickVideoResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("No video selected");
            return;
        }
        Uri uri = result.getData().getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) { }
        String name = "video";
        long size = -1;
        String mime = getContext().getContentResolver().getType(uri);
        try (Cursor cursor = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (nameIndex >= 0) name = cursor.getString(nameIndex);
                if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex);
            }
        } catch (Exception ignored) { }
        if (size <= 0) {
            call.reject("Android could not read the video file size. Choose a file stored on this device.");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ret.put("name", name);
        ret.put("size", size);
        ret.put("mimeType", mime == null ? "video/mp4" : mime);
        call.resolve(ret);
    }

    @PluginMethod
    public void startUpload(PluginCall call) {
        String uri = call.getString("uri");
        String baseUrl = call.getString("baseUrl");
        String token = call.getString("accessToken");
        String refreshToken = call.getString("refreshToken");
        String supabaseUrl = call.getString("supabaseUrl");
        String apikey = call.getString("apikey");
        String path = call.getString("path");
        String uploadId = call.getString("uploadId");
        Object sizeValue = call.getData().opt("size");
        long size = sizeValue instanceof Number ? ((Number) sizeValue).longValue() : -1L;
        String contentType = call.getString("contentType", "video/mp4");
        if (uri == null || baseUrl == null || token == null || refreshToken == null || supabaseUrl == null || apikey == null || path == null || uploadId == null || size <= 0) {
            call.reject("Missing native upload details");
            return;
        }
        Intent service = new Intent(getContext(), NativeUploadService.class);
        service.setAction(NativeUploadService.ACTION_START);
        service.putExtra("uri", uri);
        service.putExtra("baseUrl", baseUrl);
        service.putExtra("accessToken", token);
        service.putExtra("refreshToken", refreshToken);
        service.putExtra("supabaseUrl", supabaseUrl);
        service.putExtra("apikey", apikey);
        service.putExtra("path", path);
        service.putExtra("uploadId", uploadId);
        service.putExtra("size", size);
        service.putExtra("contentType", contentType);
        if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(service);
        else getContext().startService(service);
        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        android.content.SharedPreferences prefs = getContext().getSharedPreferences("lovan_native_upload", 0);
        JSObject ret = new JSObject();
        ret.put("state", prefs.getString("state", "idle"));
        ret.put("progress", prefs.getInt("progress", 0));
        ret.put("path", prefs.getString("path", ""));
        ret.put("error", prefs.getString("error", ""));
        call.resolve(ret);
    }

    @PluginMethod
    public void resumeUpload(PluginCall call) {
        Intent service = new Intent(getContext(), NativeUploadService.class);
        service.setAction(NativeUploadService.ACTION_RESUME);
        if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(service);
        else getContext().startService(service);
        call.resolve();
    }

    @PluginMethod
    public void cancelUpload(PluginCall call) {
        Intent service = new Intent(getContext(), NativeUploadService.class);
        service.setAction(NativeUploadService.ACTION_CANCEL);
        getContext().startService(service);
        call.resolve();
    }
}
