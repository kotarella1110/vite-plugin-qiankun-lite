import { copyFile, readdir } from "node:fs/promises";
import path from "node:path";

const rootDir = path.join(import.meta.dirname, "..");
const packagesDir = path.join(rootDir, "packages");

for (const entry of await readdir(packagesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  await copyFile(
    path.join(rootDir, "README.md"),
    path.join(packagesDir, entry.name, "README.md"),
  );
}
