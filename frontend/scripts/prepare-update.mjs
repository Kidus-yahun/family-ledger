import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const frontend = dirname(here);
const repo = dirname(frontend);

const apk = join(frontend, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
const pkg = JSON.parse(readFileSync(join(frontend, "package.json"), "utf8"));
const rawNotes = process.argv[2] || "Bug fixes and improvements.";
const notes = rawNotes.replace(/\s+/g, " ").trim().slice(0, 140);

if (!existsSync(apk)) {
  console.error("APK not found - run the Android Gradle build first.");
  process.exit(1);
}

const updateDir = join(repo, "backend", "update");
mkdirSync(updateDir, { recursive: true });
copyFileSync(apk, join(updateDir, "app.apk"));
writeFileSync(
  join(updateDir, "manifest.json"),
  `${JSON.stringify(
    {
      version: pkg.version,
      notes,
      url: "/api/update/app.apk/",
      publishedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);

const distDir = join(frontend, "dist-apk");
mkdirSync(distDir, { recursive: true });
copyFileSync(apk, join(distDir, "FamilyLedger.apk"));

console.log(`Update published: v${pkg.version} -> backend/update/app.apk + manifest.json, frontend/dist-apk/FamilyLedger.apk`);
