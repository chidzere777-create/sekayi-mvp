// Replit Development adoption identity guard.
// Endpoint pins are non-secret host:port/database identities, configured only
// after independently checking Replit Database > Development and Production.
function endpointIdentity(value, label) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${label} must be a PostgreSQL URL or pinned endpoint identity.`); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)
    || !url.hostname || !url.pathname.slice(1) || url.search || url.hash) {
    throw new Error(`${label} must identify one PostgreSQL endpoint without query overrides.`);
  }
  return `${url.hostname.toLowerCase()}:${url.port || "5432"}/${decodeURIComponent(url.pathname.slice(1))}`;
}

function pinnedIdentity(value, label) {
  if (!value || value.includes("@") || value.includes("://") || value.includes("?") || value.includes("#")) {
    throw new Error(`${label} must be configured as host:port/database from Replit's database settings.`);
  }
  let url;
  try { url = new URL(`postgresql://${value.includes(":") ? value : value}`); }
  catch { throw new Error(`${label} is invalid.`); }
  if (!url.hostname || !url.pathname.slice(1) || url.search || url.hash) {
    throw new Error(`${label} is invalid.`);
  }
  return `${url.hostname.toLowerCase()}:${url.port || "5432"}/${decodeURIComponent(url.pathname.slice(1))}`;
}

export function assertDevelopmentDatabaseIdentity(targetUrl, env) {
  if (env.REPLIT_DEPLOYMENT && env.REPLIT_DEPLOYMENT !== "0") {
    throw new Error("Development adoption is forbidden inside a Replit deployment.");
  }
  if (env.NODE_ENV === "production") {
    throw new Error("Development adoption is forbidden when NODE_ENV=production.");
  }
  if (!env.DATABASE_URL) {
    throw new Error("Replit Development DATABASE_URL is required; explicit adoption URL fallback is disabled.");
  }
  const targetIdentity = endpointIdentity(targetUrl, "Adoption target");
  const workspaceIdentity = endpointIdentity(env.DATABASE_URL, "Workspace DATABASE_URL");
  if (targetIdentity !== workspaceIdentity) {
    throw new Error("Adoption target does not match the Replit workspace DATABASE_URL endpoint.");
  }
  const developmentIdentity = pinnedIdentity(
    env.SEKAYI_DEVELOPMENT_DATABASE_IDENTITY,
    "SEKAYI_DEVELOPMENT_DATABASE_IDENTITY",
  );
  const productionIdentity = pinnedIdentity(
    env.SEKAYI_PRODUCTION_DATABASE_IDENTITY,
    "SEKAYI_PRODUCTION_DATABASE_IDENTITY",
  );
  if (developmentIdentity === productionIdentity) {
    throw new Error("Development and Production endpoint pins must be different.");
  }
  if (targetIdentity !== developmentIdentity) {
    throw new Error("Workspace database endpoint does not match the independently pinned Replit Development endpoint.");
  }
  if (targetIdentity === productionIdentity) {
    throw new Error("Production database endpoint is explicitly blocked.");
  }
  return targetIdentity;
}
