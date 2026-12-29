# Repository instructions

## Releases

- `package.json` `version` is the single source of the app version (the
  Electron bundle and the updater feed read it).
  Before publishing a new release, increment it there.
- A release must use a version newer than the version currently published in
  `releases/latest/download/latest.json`.
- Every version is published as its own GitHub release, `v<version>`. Never
  delete or replace an older one: its download counts go with it. Pushing the
  `release` tag starts the workflow; it is not the published release's tag.
- Releases are macOS (Apple Silicon) only; `latest.json` carries only the
  `darwin-aarch64` entry.
- After publishing, verify that `releases/latest/download/latest.json`, the
  release asset names, and the `v<version>` Git tag all identify the intended
  version and commit.
