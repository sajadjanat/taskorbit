# Telefonchy deployment compatibility

## Native one-click upgrade configuration

The active installation now runs the ordinary `node server/index.mjs` entrypoint,
with no mounts under `/app`. Legacy PBKDF2 verification and the optional Plane
archive are part of the core server (`server/passwords.mjs` and
`server/plane-archive.mjs`). New published images built from this source retain
them without generating overlays. Existing password hashes and sessions are not
rewritten at deployment; a legacy hash converts only on its owner's successful
login.

The host-specific `compose.yaml` adds the authenticated updater with no public
port. The application cannot access Docker; only the updater has its socket.
Both services share the existing `taskorbit-board-data` volume and a new private
`taskorbit-board-updates` volume for the control token, recovery journal and cold
backups. Only the server is labeled as the upgrade target.

The administrator uses **Settings → Server updates → Check for updates → Install
update**. Installation remains explicit. With 0.3.0 still the latest published
release, the current panel correctly reports up to date. Later eligible official
releases are downloaded by immutable image ID, checked, backed up and installed;
failed replacement rolls back. The health contract retains installed capability
markers, so a candidate dropping native legacy-login/archive support is rejected.
Old code mounts/custom entrypoints are also refused before an upgrade starts.

`Dockerfile.updater-ready` bootstraps the running 0.3.0 installation from the
published image plus the tested core integration. It does not publish or claim
a new public/native release. This local image is tagged `stable` on this host;
future in-panel upgrades retag `stable` to the successfully installed release.
Until a newer official release includes this integration, do not manually pull
the old remote `stable` over the local bootstrap tag. The updater service remains
pinned to its tested bootstrap image; future updater-agent maintenance follows
the ordinary operations guide.

`enable-updater.sh` performs the one-time transition after isolated Docker
upgrade/rollback tests. It takes fresh complete backups, verifies every existing
table/column/row and restores the original service/proxy if rollout fails.
Runtime reports and backups are private under
`/opt/taskorbit-board/private/enable-updater-20261202`.

Core verification: 60 local and Linux tests, a production-data clone, native
archive file checks, authenticated update-settings browser checks at 390px/1440px
in Persian and both themes, and real Docker upgrade/failed-health rollback
fixtures. Docker fixtures retain native and legacy sessions, verify archive bytes
and successfully convert an imported password after both upgrade and rollback.
Business-data tests never run on the production volume. No native client binary
was built or tested for this server-only configuration change.

## Historical overlay deployment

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
