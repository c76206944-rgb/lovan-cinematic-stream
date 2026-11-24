# LOVAN native background upload

The Android wrapper registers `NativeUploadPlugin`, which uses Android's document picker to obtain a persistable content URI and starts `NativeUploadService` as a foreground data-sync service. The service reads the selected file in bounded 8 MiB chunks, requests short batches of signed multipart URLs from the authenticated LOVAN API, retries network failures, completes the multipart upload, and reports progress through an Android notification.

The Android build workflow copies these sources into the generated Capacitor project and registers the service and plugin. This is an initial native implementation; verify on a physical Android device with the target Backblaze/Cloudflare bucket and test backgrounding, screen lock, network loss, and app process death before treating it as production-ready.
