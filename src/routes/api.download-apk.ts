import { createFileRoute } from "@tanstack/react-router";

const RELEASE_API =
  "https://api.github.com/repos/c76206944-rgb/lovan-cinematic-stream/releases/latest";

type ReleaseAsset = {
  name?: string;
  browser_download_url?: string;
  size?: number;
};

type LatestRelease = {
  assets?: ReleaseAsset[];
};

/**
 * Serves the latest Android package from LOVAN's own domain.
 * GitHub remains the build artifact host, but visitors download through
 * lovan.site without being navigated to a GitHub page.
 */
export const Route = createFileRoute("/api/download-apk")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const releaseResponse = await fetch(RELEASE_API, {
            headers: {
              Accept: "application/vnd.github+json",
              "User-Agent": "LOVAN-Android-Download",
              "X-GitHub-Api-Version": "2022-11-28",
            },
            signal: AbortSignal.timeout(10000),
          });

          if (!releaseResponse.ok) {
            console.error("[apk-download] Release lookup failed:", releaseResponse.status);
            return new Response("The LOVAN app download is temporarily unavailable.", {
              status: 503,
              headers: { "Cache-Control": "no-store" },
            });
          }

          const release = (await releaseResponse.json()) as LatestRelease;
          const asset = release.assets?.find((item) => item.name === "app-debug.apk");
          const downloadUrl = asset?.browser_download_url;

          if (
            !downloadUrl ||
            !downloadUrl.startsWith(
              "https://github.com/c76206944-rgb/lovan-cinematic-stream/releases/download/",
            ) ||
            (asset?.size !== undefined && asset.size > 50 * 1024 * 1024)
          ) {
            console.error("[apk-download] Latest release has no valid Android APK asset.");
            return new Response("The LOVAN app download is temporarily unavailable.", {
              status: 503,
              headers: { "Cache-Control": "no-store" },
            });
          }

          const apkResponse = await fetch(downloadUrl, {
            redirect: "follow",
            signal: AbortSignal.timeout(60000),
          });

          if (!apkResponse.ok || !apkResponse.body) {
            console.error("[apk-download] APK asset fetch failed:", apkResponse.status);
            return new Response("The LOVAN app download is temporarily unavailable.", {
              status: 503,
              headers: { "Cache-Control": "no-store" },
            });
          }

          const headers = new Headers({
            "Content-Type": "application/vnd.android.package-archive",
            "Content-Disposition": 'attachment; filename="LOVAN.apk"',
            "Cache-Control": "public, max-age=60, s-maxage=60",
            "X-Content-Type-Options": "nosniff",
          });
          const length = apkResponse.headers.get("content-length");
          if (length) headers.set("Content-Length", length);

          return new Response(apkResponse.body, {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("[apk-download] Failed to serve APK:", error);
          return new Response("The LOVAN app download is temporarily unavailable.", {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          });
        }
      },
    },
  },
});
