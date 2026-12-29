// Replit Development exposes its managed database through the workspace
// endpoint. Preserve the exact platform-provided connection string, including
// sslmode=disable where that endpoint does not offer PostgreSQL TLS.
// This helper does not claim transport encryption; endpoint identity and
// Replit deployment guards remain the safety boundary for this workflow.
export function developmentClientConfig(connectionString) {
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Development database connection must use PostgreSQL.");
  }
  if (url.hash) throw new Error("Development database URL must not contain a fragment.");
  const keys = [...url.searchParams.keys()];
  if (keys.length > 1 || (keys.length === 1 && keys[0] !== "sslmode")) {
    throw new Error("Development database URL contains unsupported connection options.");
  }
  if (keys.length === 1 && !["disable", "require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode"))) {
    throw new Error("Development database URL contains an unrecognized sslmode.");
  }
  return { connectionString: url.href, connectionTimeoutMillis: 5_000 };
}
