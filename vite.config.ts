// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";
import { offlineShellPlugin } from "./offline-build";

export default defineConfig({
  vite: {
    plugins: [offlineShellPlugin(), VitePWA({
      strategies: "generateSW",
      filename: "sw.js",
      // The client output is the public root in the TanStack/Nitro deployment.
      outDir: "dist/client",
      injectRegister: null,
      registerType: "autoUpdate",
      manifest: false,
      devOptions: { enabled: false },
      integration: { closeBundleOrder: "pre" },
      workbox: {
        globDirectory: "dist/client",
        // Includes offline.html and its hashed JS/CSS entry chunks.
        globPatterns: ["**/*.{js,css,html}", "icon-*.png", "favicon.png"],
        globIgnores: ["**/sw.js", "**/upload-background.js"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // Never cache SSR navigation responses (they can contain account data).
        // When a navigation fails offline, Workbox serves the precached static downloads shell.
        navigateFallback: "/offline.html",
        navigateFallbackDenylist: [/^\\/~oauth(?:\\/|$)/],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        importScripts: ["/upload-background.js"],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\\/assets\\/[^/]+-[\\w-]+\\.(?:js|css)$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "lovan-hashed-assets", expiration: { maxEntries: 200 } },
          },
        ],
      },
    })],
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    server: { entry: "server" },
  },
});
