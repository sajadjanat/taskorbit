# One-click updates enabled — 2026-12-02

## Running configuration

- Application and updater run as `taskorbit-board` and `taskorbit-board-updater`.
  The application uses `node server/index.mjs` with zero code mounts under `/app`.
  Only `/data` and the read-only `/updates` control/state volume are mounted.
- The updater can identify exactly the labeled `board-telef` application and
  communicates through the private `updater:4311` endpoint. There is no public
  updater port and no Docker socket in the application container.
- Bootstrap image ID:
  `sha256:99fde7061a984230ff1947386c78227724e47c415bcaaabb18f2bb9fa961f310`.
  Native integration source: `c9636c5`. This is a local 0.3.0 bootstrap image,
  not a new official release. Subsequent in-panel installations select newer
  eligible releases from the official repository.
- The live backend successfully called the authenticated updater status endpoint
  and received `idle`. The updater's target validation confirmed the standard
  entrypoint and absence of version-specific mounts.
- Public health advertises native PBKDF2 login and Plane archive capabilities.
  Candidate health checks retain the current required capability set; missing
  compatibility triggers rollback rather than accepting a healthy-looking image.

## Data preservation and tests

- Fresh SQLite and complete stopped-volume backups were created under the
  root-private `private/enable-updater-20261202` deployment records directory.
- All original rows and columns in 25 tables matched their pre-rollout hashes,
  including password hashes, sessions and BLOB contents. Integrity and foreign
  keys passed. Counts remained 6 users, 3 projects, 499 tasks, 5 comments,
  9 attachments, 4,823 migration records and 11 archive files.
- 60 tests passed locally and in the built Linux container; frontend production
  build passed. Real Docker upgrade and failed-health rollback fixtures preserved
  original users, active native/legacy sessions and the named data volume. Both
  paths retained archive bytes and accepted an imported password, upgrading its
  hash only after successful login.
- Tests reject code overlays/custom commands before mutation and reject a
  candidate dropping installed compatibility. Archive tests cover session
  authentication, role/project access, escaping and file preservation.
- A separate copy of the production database passed complete existing-data
  comparisons before QA fixtures were added. All 11 archive file hashes and
  restricted-project API/resolver permissions passed there.
- The actual admin settings panel against the disposable instance checked the
  latest release with `one_click: true` and `idle`, in Persian, both themes and
  390px/1440px viewports. Production checks used public login/health/static-asset
  requests and the internal control bridge; no test sessions or business records
  were created in production.
- Public login and all four current JS/CSS asset hashes match the deployed build.
  Probe containers, disposable data/update volumes and the private local QA cookie
  were removed. Native client packaging/physical-device installation was outside
  this server-only configuration change.

## User path

Sign in as the instance administrator, open **Settings → Server updates**, and
choose **Check for updates**. With 0.3.0 still latest, up-to-date is expected.
When a newer published version is available, **Install update** starts the
backup/replacement/health-check workflow. Publication alone does not install it.
