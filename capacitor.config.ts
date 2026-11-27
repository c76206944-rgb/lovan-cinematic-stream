import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl =
  process.env.CAPACITOR_SERVER_URL ?? "https://lovan.site";
const serverHost = new URL(serverUrl).hostname;

const config: CapacitorConfig = {
  appId: "site.lovan.app",
  appName: "LOVAN",
  webDir: "dist/client",
  server: {
    // The APK build can target the feature preview without changing production.
    url: serverUrl,
    cleartext: false,
    allowNavigation: [...new Set(["lovan.site", "www.lovan.site", serverHost])],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
