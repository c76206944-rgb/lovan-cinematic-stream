/** Register no third-party ad worker. The former /sw.js worker was Monetag's
 * redirect/push worker, not an offline playback worker. Unregister old copies
 * so they cannot continue serving push or redirect behavior on returning visits.
 */
export async function registerOfflineApp(): Promise<void> {
  if (document.getElementById("offline-root")) {
    const { mountOfflineApp } = await import("../offline-entry");
    mountOfflineApp();
    return;
  }
  if (!("serviceWorker" in navigator)) return;

  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    registrations
      .filter((registration) =>
        [registration.active, registration.waiting, registration.installing].some((worker) => {
          if (!worker) return false;
          const path = new URL(worker.scriptURL).pathname;
          return path === "/sw.js" || path === "/monetag-sw.js";
        }),
      )
      .map((registration) => registration.unregister()),
  );
}