// Development adoption uses TLS regardless of the sslmode hint embedded in
// Replit's DATABASE_URL. The URL hint is removed before pg parses it because
// pg-connection-string otherwise replaces the explicit TLS configuration.

export function developmentClientConfig(connectionString) {
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Development database connection must use PostgreSQL.");
  }
  url.searchParams.delete("sslmode");
  if (url.search || url.hash) {
    throw new Error("Development database URL contains unsupported connection options.");
  }
  return {
    connectionString: url.href,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 5_000,
  };
}

export function assertVerifiedTls(client) {
  const stream = client?.connection?.stream;
  if (!stream?.encrypted || stream.authorized !== true) {
    throw new Error("Development adoption requires an encrypted TLS connection with a verified server certificate.");
  }
}
