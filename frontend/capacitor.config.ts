import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.familyledger.app",
  appName: "Family Ledger",
  webDir: "dist",
  server: {
    androidScheme: "http",
  },
};

export default config;
