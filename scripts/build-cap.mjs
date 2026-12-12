import { existsSync, renameSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const callbackPath = path.join(root, "src/app/auth/callback/route.ts");
const callbackBackup = path.join(root, "src/app/auth/callback/.route.ts.capbak");

const parked = existsSync(callbackPath);
if (parked) {
  renameSync(callbackPath, callbackBackup);
}

try {
  // Clear .next cache before export so no stale server manifests remain
  rmSync(path.join(root, ".next"), { recursive: true, force: true });
  execSync("CAPACITOR_BUILD=true npx next build", { stdio: "inherit" });
} finally {
  if (parked && existsSync(callbackBackup)) {
    renameSync(callbackBackup, callbackPath);
  }
}

execSync("npx cap sync android", { stdio: "inherit" });
