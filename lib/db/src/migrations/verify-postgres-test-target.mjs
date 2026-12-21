import pg from "pg";
import { postgresTestTarget } from "../../../../tests/support/postgres-target.mjs";

const expected = {
  hostname: "127.0.0.1",
  port: "55432",
  database: "sekayi_test",
};

const target = new URL(postgresTestTarget(process.env));
if (
  target.hostname !== expected.hostname ||
  target.port !== expected.port ||
  target.pathname !== `/${expected.database}`
) {
  throw new Error("Refusing any target other than the disposable loopback sekayi_test service.");
}

const client = new pg.Client({
  connectionString: target.href,
  connectionTimeoutMillis: 5_000,
  application_name: "sekayi-d1-target-identity-check",
});

try {
  await client.connect();
  const result = await client.query(`
    SELECT
      current_database() AS database_name,
      current_setting('server_version_num')::integer AS server_version_num,
      inet_server_port() AS server_port,
      pg_is_in_recovery() AS in_recovery
  `);
  const identity = result.rows[0];

  if (
    identity?.database_name !== expected.database ||
    !Number.isInteger(identity.server_version_num) ||
    identity.server_version_num < 160_000 ||
    identity.server_version_num >= 170_000 ||
    identity.server_port !== 5432 ||
    identity.in_recovery !== false
  ) {
    throw new Error("The connected PostgreSQL server did not match the expected isolated PostgreSQL 16 service.");
  }

  console.log("Verified the disposable loopback sekayi_test target: PostgreSQL 16; read-only identity query only.");
} finally {
  await client.end();
}
