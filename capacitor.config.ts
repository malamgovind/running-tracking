import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.malamgovind.runningtracking",
  appName: "Running Tracking",
  webDir: "out",
  android: {
    allowMixedContent: false,
  },
};

export default config;
