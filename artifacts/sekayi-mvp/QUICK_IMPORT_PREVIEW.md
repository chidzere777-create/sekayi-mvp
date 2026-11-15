# Sekayi Quick Import preview prototype

Quick Import is available only in the Vite development Preview. Its seller-dashboard entry point is guarded by `import.meta.env.DEV`; the catalogue preview and image-fetch API routes are mounted only when the API server runs with `NODE_ENV=development`. Production builds do not render the feature, and production API startup does not mount its external-fetch routes.

## Current import methods

- Public HTTPS product/catalogue pages: the API reads a small HTML response and extracts Product JSON-LD or Open Graph metadata. It does not execute page scripts, follow redirects, or read private/group content.
- Pasted product descriptions: deterministic local parsing; no AI or paid parsing service is used.
- Local photos: images remain in the browser until the seller confirms import and are validated against Sekayi's existing image types and 2 MB per-image limit.
- WhatsApp Business: unavailable until a Meta app and authorized integration are configured. Sekayi never asks for Meta passwords or browser-visible access tokens.

All proposed rows are editable and selectable. The seller must explicitly confirm import. Each confirmation imports at most 10 listings, creates them through the existing product API, and marks successful rows so a retry in the same review session does not resubmit them. Duplicate names are compared with the seller's existing products; source IDs can detect repeated candidates in the current import batch, but the existing product schema has no source-ID field for matching old listings. Duplicates are never overwritten. Sekayi's existing product schema is USD-only, so non-USD rows must be manually converted and changed to USD before import.

Local and copied catalogue images use the existing product image fields (base64 data stored in PostgreSQL). This avoids a database migration or new paid storage service, but large image batches can increase database size; photo size and per-product image-count limits are retained.

## Important security limitation

The current marketplace does not authenticate seller sessions on the server. The dashboard identifies the seller through an ID in browser `localStorage`, and existing product write APIs trust the supplied seller ID without verifying ownership. This prototype deliberately reuses that existing workflow and does not repair it. It must not be enabled for production sellers until server-verified seller authentication and ownership checks are implemented.

No database schema, production records, persistent image-storage configuration, Meta credentials, or deployment settings are changed by this prototype.
