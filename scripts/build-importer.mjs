import * as esbuild from "esbuild";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const committed = path.join(root, "scripts/importer");
const check = process.argv.includes("--check");
const outdir = check ? mkdtempSync(path.join(tmpdir(), "importer-")) : committed;
const files = ["assert-rehearsal-database.mjs", "rehearse-subscription-import.mjs"];

await esbuild.build({
  absWorkingDir: root,
  entryPoints: {
    "assert-rehearsal-database": "scripts/assert-rehearsal-database.ts",
    "rehearse-subscription-import": "scripts/rehearse-subscription-import.ts",
  },
  outdir,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outExtension: { ".js": ".mjs" },
  logLevel: "warning",
});

if (!check) {
  process.exit(0);
}

let mismatch = false;
for (const file of files) {
  const built = readFileSync(path.join(outdir, file));
  const saved = readFileSync(path.join(committed, file));
  if (!built.equals(saved)) mismatch = true;
}
rmSync(outdir, { recursive: true, force: true });
if (mismatch) {
  console.error("Importer bundle is stale. Run node scripts/build-importer.mjs");
  process.exit(1);
}
