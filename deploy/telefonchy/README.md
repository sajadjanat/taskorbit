# Telefonchy deployment compatibility

This is the host-specific adapter for `https://board.telef.ir`, not a replacement
for the standard TaskOrbit deployment. It retains authenticated Plane archives
and bounded Django PBKDF2 password verification with native rehash on login.
Restricted project access uses TaskOrbit's canonical project-access predicate,
including the legacy resolver. Archive comment ordering explicitly names its
table to avoid ambiguous columns.

`build-compat.mjs` generates an overlaid `server/app.mjs` from the exact published
image source and refuses unknown upstream shapes. `app-entry.mjs` mounts at
`/app/aapanel-entry.mjs`. The frontend includes the prior deployment's stale
workspace-callback guard; rebuild it from this checkout.

## Deployed 2026-12-02

- Base image: `ghcr.io/sajadjanat/taskorbit:v0.3.0`, manifest
  `sha256:05b518e799eb7c397ead1d644a633503980c515b7425595f5fe59ff54344e74a`.
- Deployment directory: `/opt/taskorbit-board`; data volume remains
  `taskorbit-board-data`; backend remains private on `127.0.0.1:4310`.
- New overlays: `releases/0.3.0-20261202/{app-entry.mjs,compat/app.mjs,compat/dist}`.
  The old adapter and overlays remain available for rollback.
- Private rollout records: `/opt/taskorbit-board/private/upgrade-20261202-030`.
  The previous Compose/site configuration, complete stopped-volume archive,
  SQLite backup and before/after manifests are retained there. Do not publish
  the private files or run the disposable probe against the live database.

`upgrade-030.sh` is a one-host, one-time rollout script: it temporarily gates
only this site, stops only TaskOrbit, takes fresh backups, pins the new image,
verifies every prior table/column/row including attachment blobs, then restores
the public proxy. On failure it restores the prior Compose configuration and
service; it does not overwrite the database with an old snapshot.

## Verification

- 56 API/MCP/workflow/upgrade/compatibility tests pass locally and in a disposable
  container using the actual published Linux image. `npm run build` passes.
- Legacy verification tests use temporary databases, cover incorrect/malformed
  hashes and verify a single successful conversion preserving identity.
- A separate copy of the live database migrated with integrity and foreign-key
  checks passing; all 22 previous tables and all original column values matched.
- Disposable archive checks verified all 11 stored-file SHA-256 values and both
  denied/granted restricted-project access through the main API and resolver.
- Authenticated Chromium checks against that disposable instance passed in
  Persian at 390px/1440px, light/dark, with project/task data, archive access,
  no page errors and no document overflow. No test business data was written
  to production.
- The live rollout preserved 6 accounts, 3 projects, 499 tasks, 5 comments,
  9 attachments, 4,823 archive records and 11 archive files, plus all other
  original rows and values. Native builds and physical devices were not tested
  as part of this server-only rollout.

`sqlite-manifest.py` creates private read-only fingerprints and verifies existing
columns after additive migrations. `verify-staged.mjs` deliberately writes QA
identities and permissions and must ONLY run on the disposable probe instance.
