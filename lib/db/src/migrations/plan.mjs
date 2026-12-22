import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAndValidateManifest } from "./manifest.mjs";

const databasePackageDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const migrationsDirectory = resolve(databasePackageDirectory, "migrations");

const { migrations, issues } = await loadAndValidateManifest(migrationsDirectory);

if (issues.length > 0) {
  console.error("Migration manifest validation failed:");
  for (const issue of issues) console.error(`- ${issue}`);
  process.exitCode = 1;
} else {
  console.log("Migration plan (database-free; no SQL will be executed):");
  migrations.forEach((migration, index) => {
    console.log(
      `${index + 1}. ${migration.kind} ${migration.id}  ${migration.file}  sha256:${migration.sha256}`,
    );
    if (migration.kind === "baseline" && migration.includes.length > 0) {
      console.log(`   Includes historical migrations: ${migration.includes.join(", ")}`);
    }
  });
  console.log("Manifest and checksums are valid. No database was accessed.");
}
