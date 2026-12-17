# Migration

No shims. Old filenames are deleted. Change every `uses:` in the same window. Pin every public callee as [PINNING.md](PINNING.md) requires. `v2.0.0` is a historical immutable tag, not the consumer pin.

## v3 to v4

Before moving a caller to v4, check these behavior changes:

- `ci-conformance.yml` replaces the scalar `release-kind` input with `release-kinds`, a comma-separated list without spaces drawn from `none`, `npm`, `pypi`, `crates`, `binary`, `container`, and `application`. A caller passing the removed `release-kind` input fails at call time; rename it to `release-kinds` and write the list form, for example `'npm,crates'`.

No qntx or qntx-labs caller needs a code change for v4. Code search at release preparation found `release-kind` only inside this repository, and the conformance workflow itself is not yet called by another repository — the nostr and erc8004 pilots were held for `release-kinds`.

## v2 to v3

Before moving a caller to v3, check these behavior changes:

- `ci-node.yml` is removed. Confirm the caller does not use it.
- Toolchain inputs and version files must match `^[A-Za-z0-9][A-Za-z0-9._+-]*$`; ranges and aliases such as `lts/*` and `^1.4.0` fail.
- `deploy-cloudflare.yml` no longer treats an empty `bun-version` as a request to skip Bun; it installs the resolved Bun version.

Blank Bun, Node.js, Python, and cargo-fuzz inputs fall back to the exact defaults recorded in `actions/conformance/versions.json`. Bun resolution checks `.bun-version`, then top-level `packageManager`, then `devEngines.packageManager` before that default. Many current qntx Bun callers resolve `1.4.0` from `devEngines.packageManager` or `packageManager`, so they remain on `1.4.0` until their own `package.json` changes. Explicit input and file values pass through unchanged; exactness beyond the default remains caller-owned.

No current qntx caller needs a code change for v3. The post-change org audit replayed 89 ecosystem resolutions across 73 affected invocations in 29 repositories with zero errors; it found no `ci-node.yml` caller, no rejected range or alias, and no reliance on the removed empty-`bun-version` skip behavior.

## Exact toolchain resolution

Blank Bun, Node.js, Python, and cargo-fuzz toolchain inputs no longer select the moving `1.4`, `24`, `3.13`, or `nightly` toolchains. Resolution is explicit input first, then caller version files, then an exact pinned default. Bun files are `.bun-version`, top-level `packageManager` beginning `bun@`, then `devEngines.packageManager` naming Bun; Node.js reads `.node-version`; Python reads `.python-version`; fuzz reads the repository-root `.github/nightly-toolchain`. The fallback pins are read from `actions/conformance/versions.json`.

Explicit input and file values pass through unchanged, even when they are partial versions such as `1.4` or `3.13`. A caller that needs an exact patch or dated nightly must write that exact value in its input or version file; the reusable workflows do not coerce it. `ci-rust.yml` also passes `--locked` to clippy, build, and test, so the selected Cargo working directory must commit `Cargo.lock`; the org caller audit at introduction found one in every caller working directory.

## File mapping

| Old                           | New                     | `with` / `secrets`                                                                                                                                                                                                    | Caller `permissions`                                                                 | Required check-run                                                                                    |
| ----------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `ci-rust.yml@main`            | `ci-rust.yml`           | Keep `submodules: true` where used. `toolchain` → `rust-version`.                                                                                                                                                     | `contents: read`                                                                     | `ci / build` → `ci / ci`                                                                              |
| `ci-bun.yml@main`             | `ci-bun.yml`            | Blank `bun-version` resolves a caller version file or the exact pinned default. Do not pass `latest`.                                                                                                                 | `contents: read`                                                                     | `ci / build` → `ci / ci`                                                                              |
| `ci-foundry.yml@main`         | `ci-foundry.yml`        | **Required `submodules: true`** when `lib/` is a submodule. Add `[profile.ci]` or pass `foundry-profile: default`.                                                                                                    | `contents: read`                                                                     | `ci / Foundry project` → `ci / ci`                                                                    |
| `python.yml@main`             | `ci-python.yml`         | `python-version: '3.13'` still valid.                                                                                                                                                                                 | `contents: read`                                                                     | `call-ci / build` → `call-ci / ci`                                                                    |
| `publish-crates.yml@main`     | `publish-crates.yml`    | `packages` / `timeout-minutes` kept. `toolchain` → `rust-version`.                                                                                                                                                    | `contents: read` + `CARGO_REGISTRY_TOKEN`                                            | `publish / Build, Test & Publish` → `publish / publish`                                               |
| `publish-npm.yml@main`        | `publish-npm.yml`       | Workspace install at `install-directory` (default `.`). Package publish at `working-directory`. OIDC only: `NPM_TOKEN` and `registry-url` removed — configure a Trusted Publisher on npmjs.com and delete the secret. | `contents: read` + `id-token: write`                                                 | `publish / Build & Publish` → `publish / publish`                                                     |
| `publish-npm-bun.yml@main`    | `publish-npm.yml`       | **`package-manager: bun`**. `bun-version` default `'latest'` removed (do not pass `latest`; blank resolves exactly).                                                                                                  | OIDC: must add `id-token: write`.                                                    | `publish / Build & Publish` → `publish / publish`                                                     |
| `python-publish.yml@main`     | `publish-pypi.yml`      | Secret id **`PYPI_TOKEN`** (repo may dual-write the old secret). Token only — OIDC/attestations removed (pypi/warehouse#11096); drop `id-token`/`attestations` from caller permissions.                               | `contents: read` + `PYPI_TOKEN` (required)                                           | `call-publish / Build & Publish` → `call-publish / publish`                                           |
| `publish-pypi.yml@main`       | `publish-pypi.yml`      | `PYPI_API_TOKEN` → `PYPI_TOKEN`.                                                                                                                                                                                      | Same as row above.                                                                   | `publish / Build & Publish` → `publish / publish`                                                     |
| `docker.yml@main`             | `publish-container.yml` | Keep `no-cache: true`. Suggest `platforms: linux/amd64`. No OIDC → **`attest: false`**.                                                                                                                               | `contents: read` + `packages: write`; attest also needs `id-token` + `attestations`. | `docker / build` → `docker / publish`                                                                 |
| `container-build.yml@main`    | `publish-container.yml` | Secrets `registry-username` / `registry-password` → `REGISTRY_USERNAME` / `REGISTRY_PASSWORD`. `attest` default true.                                                                                                 | Same as docker row.                                                                  | `build / build` → `{job} / publish` (default `push: true`)                                            |
| `release.yml@main`            | `release.yml`           | None required.                                                                                                                                                                                                        | `contents: write`                                                                    | `release / release`                                                                                   |
| `release-rust.yml@main`       | `release-rust.yml`      | `bin` / `package` / `cross-*` kept. `toolchain` → `rust-version`.                                                                                                                                                     | `contents: write`                                                                    | Matrix `release / Build <target>` unchanged. `release / Publish GitHub Release` → `release / release` |
| `deploy-pages.yml@main`       | `deploy-pages.yml`      | Blank `bun-version` resolves a caller version file or the exact pinned default.                                                                                                                                       | `contents: read` + `pages: write` + `id-token: write`                                | `deploy / build` and `deploy / deploy`                                                                |
| `deploy-mkdocs.yml@main`      | `deploy-mkdocs.yml`     | None required.                                                                                                                                                                                                        | `contents: write`                                                                    | `deploy / deploy`                                                                                     |
| `repo-stale.yml@main`         | `ops-stale.yml`         | None required. Caller owns `schedule`.                                                                                                                                                                                | `issues: write` + `pull-requests: write`                                             | `{caller-job} / stale`                                                                                |
| `stale.yml@main`              | `ops-stale.yml`         | None required. openai-python caller job id is `close-stale`.                                                                                                                                                          | Same as repo-stale.                                                                  | `close-stale / stale` (openai-python); other repos: `{caller-job} / stale`                            |
| `repo-sync-folder.yml@main`   | `ops-sync.yml`          | Secret `token` → `SYNC_TOKEN` (omit to use `github.token`).                                                                                                                                                           | `contents: write`                                                                    | `sync / sync`                                                                                         |
| `gen-openapi-client.yml@main` | **deleted**             | No replacement. No `gen-` prefix.                                                                                                                                                                                     | —                                                                                    | —                                                                                                     |
| `ci-cpp.yml@main`             | **deleted**             | No replacement. Historical `c-cpp.yml` is also gone.                                                                                                                                                                  | —                                                                                    | —                                                                                                     |
| `ci-dart.yml@main`            | **deleted**             | No replacement. Historical `dart.yml` is also gone.                                                                                                                                                                   | —                                                                                    | —                                                                                                     |

## Breaking input and secret renames

| Old                                       | New                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------- |
| `toolchain`                               | `rust-version` (`ci-rust`, `publish-crates`, `release-rust`)                  |
| `PYPI_API_TOKEN`                          | `PYPI_TOKEN`                                                                  |
| `token` (`repo-sync-folder`)              | `SYNC_TOKEN`                                                                  |
| `registry-username` / `registry-password` | `REGISTRY_USERNAME` / `REGISTRY_PASSWORD`                                     |
| `publish-npm-bun.yml`                     | `publish-npm.yml` + `package-manager: bun`                                    |
| `foundry-profile` default `default`       | default `ci`                                                                  |
| Foundry implicit `submodules: recursive`  | `submodules: false`. Foundry `lib/` callers **must** pass `submodules: true`. |
| Node package manager auto-detect          | `package-manager` default `'npm'`                                             |
| `bun-version: latest`                     | blank input resolves a version file or exact pinned default                   |
| `docker.yml` single-arch amd64            | `publish-container.yml` default `linux/amd64,linux/arm64`, `attest: true`     |
| CI job id `build` / `check`               | `ci`                                                                          |
| Callee `jobs.<id>.name` display strings   | unset (check-run right half is the job id)                                    |

## Deleted names (not restored)

`python.yml`, `python-publish.yml`, `docker.yml`, `publish-npm-bun.yml`, `container-build.yml`, `gen-openapi-client.yml`, `ci-cpp.yml`, `ci-dart.yml`, `repo-sync-folder.yml`, plus historical `bun.yml`, `c-cpp.yml`, `foundry.yml`, `go.yml`, `node.js.yml`, `dart.yml`, `npm-publish.yml`, `bun-publish.yml`, `rust.yml`, `rust-publish.yml`, `rust-cd.yml`, `github-pages.yml`, `sync-repo-folder.yml`.

`stale.yml` and `repo-stale.yml` exist as `workflow_call` forwards to `ops-stale.yml` so unmigrated `@main` callers do not fail. They are not the public API. New callers still use `ops-stale.yml`.

## Docs validator CLI (fan-in / local)

`ci-docs.yml` caller YAML is unchanged. Programmatic use is the CLI, not `import()`:

```bash
cd actions/validate-docs-tree
bun install --frozen-lockfile
bun validate-docs-tree.ts "$docsDir" --lint
```

Do not `bun install` at the workflows root for the validator. `--lint` loads sibling `docs-tree.markdownlint.jsonc`. `MARKDOWNLINT_CONFIG` is not read. Absolute `<docs-dir>` is allowed (fan-in tmp).

## Post-cutover scan

```bash
gh search code --owner qntx 'qntx/workflows/.github/workflows' --limit 200
```

Must not reappear: `python.yml@`, `docker.yml`, `publish-npm-bun.yml`, `container-build.yml`, `ci-cpp.yml`, `ci-dart.yml`, `repo-sync-folder.yml`, `gen-openapi`, `ops-docs-fan-in.yml`.

## Post-v2.0.0 (`ops-dependabot`)

1. Drop `pull_request` / `pull_request_target` from `on:`.
2. Add `schedule` if the caller only had a PR event. Daily: `0 4 * * *` (04:00 UTC).
3. Drop any `dependabot[bot]`-only job `if:` (schedule actor is not Dependabot; that `if:` skips the sweep on the current release).
4. Leftover PR runs skip and must not share the sweep concurrency group (`…-${{ github.event.pull_request.number || 'sweep' }}` stays in the callee).
5. Add `checks: read` and `actions: read` on the caller workflow and `jobs.merge` (GitHub intersects with the callee). Rollup 403 is fail until those scopes are granted.
