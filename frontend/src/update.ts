import { registerPlugin } from "@capacitor/core";
import { getApiBase } from "./api";
import pkg from "../package.json";

export const APP_VERSION: string = pkg.version;

const AppUpdate = registerPlugin<{ downloadAndInstall: (options: { url: string }) => Promise<void> }>(
  "AppUpdate",
);

export interface UpdateManifest {
  version: string;
  notes?: string;
  url?: string;
  publishedAt?: string;
}

function compare(a: string, b: string): number {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

export async function checkForUpdate(): Promise<UpdateManifest | null> {
  try {
    const res = await fetch(`${getApiBase()}/update/manifest/`, { cache: "no-store" });
    if (!res.ok) return null;
    const manifest = (await res.json()) as UpdateManifest;
    if (!manifest.version || compare(manifest.version, APP_VERSION) <= 0) return null;
    return manifest;
  } catch {
    return null;
  }
}

export async function runUpdate(): Promise<"native" | "browser"> {
  const url = `${getApiBase()}/update/app.apk/`;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) {
    await AppUpdate.downloadAndInstall({ url });
    return "native";
  }
  window.location.href = url;
  return "browser";
}
