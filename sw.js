// LOVAN no longer installs Monetag's push-notification service worker.
// Keep this root-scoped worker inert so browsers can update and retire the
// previously installed Monetag worker without losing the app's registration.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
