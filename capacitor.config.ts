import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "site.lovan.app",
  appName: "LOVAN",
  webDir: "dist/client",
  server: {
    // LOVAN is a server-rendered PWA. Load the live production site so
    // authentication, catalogue data, playback and admin APIs stay online.
    url: "https://lovan.site",
    cleartext: false,
    allowNavigation: ["lovan.site", "www.lovan.site"],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
