# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- `actions/hardened-checkout`: accept optional `filter` input and forward it to `actions/checkout` for partial clones (such as `blob:none`).
- `deploy-cloudflare.yml`: on self-hosted runners, checkout with `fetch-depth: 0` and `filter: blob:none` to avoid shallow-clone churn while keeping GitHub-hosted checkouts unchanged (`fetch-depth: 1`, empty `filter`); reuse a preinstalled `wrangler` on `PATH` when its version exactly matches `wrangler-version` instead of reinstalling globally.

## [4.1.6] - 2026-12-31

### Changed

- `actions/conformance/versions.json`: Rust stable target advanced from `1.100.1` to `1.101.0` (released 2026-12-24, past the seven-day cooldown). The conformant Rust fixture is updated to match.

## [4.1.5] - 2026-12-31

### Fixed

- `actions/validate-docs-tree` now runs `markdownlint-cli2` from the docs root with `--no-globs`, `--no-modules`, literal relative file paths, and its explicit bundled `--config`, so caller root `.markdownlint-cli2.*` files (such as ones extending uninstalled `node_modules/...` configs) are not loaded and stderr diagnostics are preserved on failure.

## [4.1.4] - 2026-12-31

### Fixed

- `ops-stale.yml` now accepts a `runs-on` runner label (default `ubuntu-latest`) so callers can run the stale sweep on a self-hosted runner.

## [4.1.3] - 2026-12-29

### Fixed

- `ops-dependabot` fails the sweep when `gh`, `jq` or Python 3 is missing or PR enumeration fails, rather than reporting an empty success. Failed commit lookups count as failures instead of skipped updates.

## [4.1.2] - 2026-12-29

### Fixed

- `ops-dependabot.yml` now accepts a `runs-on` runner label (default `ubuntu-latest`) so callers can run the sweep on a self-hosted runner.
- `ops-dependabot` reports SHA-only bumps with Dependabot's `github_actions` label as `skip:digest-update` instead of `skip:unhandled-update-type`. The `github-actions` spelling still works.

## [4.1.1] - 2026-12-19

### Fixed

- `actions/conformance/versions.json`: Rust stable target corrected from `1.100.0` to `1.100.1` (released 2026-11-27, past the seven-day cooldown). The conformance `version-files` check had been forcing callers to downgrade below the latest stable; the conformant Rust fixture is updated to match.

## [4.1.0] - 2026-12-19

### Added

- `ci-conformance.yml`: the new `readme-style` check enforces the mechanical organization README house style: a root `README.md` beginning with the `<!-- markdownlint-disable MD033 MD041 -->` sentinel, a non-empty level-one `# <name>` first heading with only blank space and HTML comments before it, no level-two section other than `## License`, no headings below level two and no second level-one heading, the exact QuantX footer block ending the file (only blank space and HTML comments may follow), and consistency between the `## License` section and root `LICENSE*` files. The workflow derives the repository name and visibility from the workflow context so the check also enforces the exact `# <name>` title and the `project.` versus `open-source project.` footer variant; direct `actions/conformance` runs opt in with `--repository-name` and `--repository-visibility`. Wording quality, sentence count, and `## License` body wording remain deliberately unchecked.

### Fixed

- `ci-conformance.yml`: `readme-style` now follows CommonMark structure for the rules it checks. Setext level-two sections (`Usage`/`-----`) are reported like `##` sections, and a setext `License` section is reported as a non-ATX License heading instead of a misleading "section is absent"; license-file consistency treats it as an existing License section. Headings and footers inside CommonMark HTML blocks (`<div>` and other block tags, `<?`, `<!X`, `<![CDATA[`, `<script>`-family, and comment blocks that start a line) no longer count as sections, and inline comments only mask text inside their own paragraph — a mid-line unterminated `<!--` no longer hides the rest of the README. Complete inline comments are stripped from heading and footer text, and indented code no longer satisfies the footer rules.
- `docs/CATALOGUE.md`: `readme-style` is now listed among the `ci-conformance.yml` checks.
- `docs/CONFORMANCE.md` and `examples/ci-conformance.yml`: the v4.0.0 caller example is pinned to the v4.0.0 release commit `97f588fd85fe4c68c91ae4072ea6a80a30469400`.

## [4.0.0] - 2026-12-17

### Changed

- `ci-conformance.yml` replaces the scalar `release-kind` input with `release-kinds`, a comma-separated list without spaces drawn from `none`, `npm`, `pypi`, `crates`, `binary`, `container`, and `application`. A repository that releases to several registries in lockstep — npm packages and Rust crates, for example — now has a correct value. Empty entries, duplicates, unknown kinds, and `none` combined with another kind are usage errors (exit 2). The parsed set is recorded in `report.md` and as an array under `inputs["release-kinds"]` in `report.json`. A caller passing the removed `release-kind` input now fails at call time; no released caller passed it. `examples/ci-conformance.yml` is new.

### Fixed

- `SECURITY.md` and `docs/PINNING.md` examples name the immutable v3.1.0 release pin, and the stale compatibility aliases no longer recommend consuming a moving major tag.

## [3.1.0] - 2026-12-16

### Added

- `ci-conformance.yml` (`CI / Conformance`): reusable organization configuration conformance check. Inputs `languages` (`rust`, `typescript`, `both`, `none`), `release-kind`, `license-policy` (`rust-dual`, `ts-mit`, `agpl-exception`, `private-unreleased`), `strictness` (`report` by default, or `enforce`) and `exceptions` (a dated YAML exceptions file in the caller), plus the shared CI inputs. Report mode writes findings to the job summary, warning annotations and the `conformance-report-<slug>` artifact and passes; enforce mode fails on any finding that is not excepted; usage and runtime errors exit 2 in both modes. v1 checks are semantic (TOML, JSON and YAML are parsed): SHA-pinned `uses:` with full `vX.Y.Z` version comments, Dependabot coverage per ecosystem directory, committed lockfiles, exact caller version files matching the version data, license file type, root `AGENTS.md` (the qntx/.github repository supplies the organization SECURITY/CODE_OF_CONDUCT/CONTRIBUTING/SUPPORT/FUNDING and template defaults, so local copies are optional), symlink safety, `@qntx/tsconfig`/`@qntx/oxlint`/`@qntx/oxfmt` adoption and exact TypeScript package pins, and Rust `rustfmt.toml`, `clippy.toml`, workspace lints and `deny.toml` against canonical templates.
- `ci-conformance.yml` never reads file content through symlinks or descends into symlinked directories. A symlink resolving outside the repository root is reported by the `symlinks` check without exposing its target path or content; a configuration file symlink, including the exceptions file, is reported instead of being parsed.
- `ci-conformance.yml` exceptions are narrow and visible: every entry requires a known non-`exceptions` check, a repository-relative concrete path or final-segment glob under literal directories, a reason, and an expiry at most 180 days after the run date. Recursive globs, wildcard directory segments, root-level globs, duplicates, expired, malformed, unknown and stale entries are findings. Applied entries emit notice annotations and are listed in the step summary's `Applied exceptions` table and the JSON report's top-level `exceptions` array.
- `ci-conformance.yml` names the report artifact `conformance-report-<slug>` from `working-directory`, so several calls in one run do not collide.
- `actions/conformance`: the private Bun/TypeScript checker behind `ci-conformance.yml`, with no runtime dependencies and unit tests over one conformant fixture per language and one failing fixture per check in `fixtures/conformance/`. Inside a git work tree it inventories `git ls-files` and fails on a git error instead of falling back to the working tree.
- `actions/conformance/versions.json`: machine-readable exact target versions for Bun, Node.js, Python, uv, Rust stable, the fuzzing nightly, TypeScript, `@qntx/tsconfig`, `@qntx/oxlint` and `@qntx/oxfmt` (the published registry artifacts).
- `actions/conformance/templates/rust/`: canonical `rustfmt.toml`, `clippy.toml`, `deny.toml` and workspace lint data. cargo-deny advisory database path and URL settings are not compared.
- `docs/CONFORMANCE.md`: conformance checks, exceptions schema, artifact naming, strictness and exit codes, version data, and follow-ups. Follow-ups not covered by v1: Dependabot shape (weekly, `cooldown.default-days: 7`, `*-minor-patch` groups); Rust edition 2024, resolver 3, workspace `rust-version`/MSRV (not in `versions.json`); TypeScript root `"type": "module"`, `lint`/`typecheck`/`build`/`test` scripts, Vite+/`vite` alias pins; the README standard; `ci.yml` entry naming, CODEOWNERS, `.gitattributes`, `.editorconfig`, markdownlint, commit subject length; and checks that use `release-kind` (validated and recorded only).
- `AGENTS.md`: repository layout, local gate commands and release flow.
- Self-CI `conformance` job runs `ci-conformance.yml` on this repository in report mode with `.github/conformance-exceptions.yml`, which excepts only deliberate test material; self-CI `conformance-fixture` runs the TypeScript conformance fixture in enforce mode without exceptions; the `tests` job typechecks and tests the checker. Self-CI also exercises `actions/setup-rust` on a real runner in a fixture with no toolchain file and asserts the stable fallback.

### Changed

- `actions/setup-rust` installs toolchains with rustup directly instead of `dtolnay/rust-toolchain`. Explicit and stable modes keep rustup bootstrap on Unix and Windows, checksum-race retries, `--force-non-host`, minimal profile, components/targets, best-effort `rustup default`, `CARGO_HOME`, the `CARGO_INCREMENTAL` and `CARGO_TERM_COLOR` defaults, and the Rust 1.66-1.71 registry/curl workarounds. Toolchain-file mode installs the file-selected toolchain, adds requested components/targets without changing the default, and applies the same old-version workarounds to the file-selected compiler.
- `actions/resolve-toolchain` reads Bun, Node.js, Python and fuzz-nightly defaults from `actions/conformance/versions.json` at runtime instead of carrying copied literals. The self-CI default assertions also read expected values from that file; uv pins cannot be read by `astral-sh/setup-uv` and remain exact input pins covered by `actions/conformance/versions.test.ts`.
- `SECURITY.md` and the conformance `pinned-uses` check now require a full `# vX.Y.Z` release comment for every SHA-pinned action, not only qntx actions.
- `README.md` follows the README standard; the Pinning section moved to `docs/PINNING.md`.

## [3.0.0] - 2026-12-15

Breaking:

- `ci-node.yml` is removed.
- Toolchain inputs and version files now reject ranges and aliases such as `lts/*` and `^1.4.0`.
- `deploy-cloudflare.yml` no longer treats an empty `bun-version` as a request to skip Bun; Bun is installed at the resolved version.

### Added

- `publish-npm.yml`, `publish-crates.yml`, `publish-container.yml`, `release-rust.yml`, and `release.yml`: caller-selected `environment` input (default `''`) for the credential-bearing publish/release job. In `publish-npm.yml` it applies only to the privileged `publish` job, not the unprivileged `pack`; in `publish-container.yml` it applies to the privileged `publish`/`push` jobs, not the build-only job. Self-CI exercises the input without requiring a real protected environment.
- Self-CI end-to-end resolver coverage for an explicit input, every caller version-file source, and the exact default, plus assertions that `ci-rust.yml` runs clippy/build/test with `--locked`.

### Changed

- Bun, Node.js, Python, and cargo-fuzz toolchain inputs now resolve through the private `actions/resolve-toolchain` composite when empty: explicit input first, then caller version files, then an exact pinned default. Bun files are `.bun-version`, top-level `packageManager` beginning `bun@`, then `devEngines.packageManager` naming Bun; Node.js reads `.node-version`; Python reads `.python-version`; fuzz reads `.github/nightly-toolchain`. The moving defaults are replaced by Bun `1.4.5` (released 2026-11-19), Node.js `26.15.0` (released 2026-12-07), Python `3.15.2` (released 2026-10-25), and `nightly-2026-11-14` for fuzz. The resolver prints the winning version, source, and path in the job log and step summary. `publish-npm.yml` resolves Node.js in the unprivileged `pack` job and passes the same resolved version into the no-checkout privileged `publish` job.
- `ci-rust.yml` clippy, build, and test now pass `--locked`, matching the existing package dry-run.
- `README.md` and `SECURITY.md` now match [docs/PINNING.md](docs/PINNING.md): consumers pin the full commit hash of a published release with a same-line version comment and update it with Dependabot; the moving major alias `v<major>` (now `v3`) is not a consumer pin.
- `deploy-cloudflare.yml`: an empty `bun-version` no longer skips Bun; Bun is always installed at the resolved version.
- Toolchain inputs and version files must match `^[A-Za-z0-9][A-Za-z0-9._+-]*$`; ranges and aliases such as `lts/*` or `^1.4.0` now fail instead of being passed to the setup action. An array-form `devEngines.packageManager` is ignored.
- Python setup pins uv `0.13.13` (released 2026-12-04); Python `3.15.2` is the newest stable CPython listed by that uv release.

### Removed

- `ci-node.yml`: deleted the obsolete unused Node.js matrix workflow instead of retaining floating Node.js major-version defaults; no qntx repository calls it.

## [2.16.0] - 2026-12-14

### Added

- `ci-*.yml`: shared input `fetch-depth` (default `1`), passed through `$/actions/hardened-checkout` to `actions/checkout`; `0` fetches all history for all branches and tags for commit-message and `origin/main..HEAD` scans. The composite already defaulted to `1`, so callers that omit the input keep the existing checkout behaviour. Self-CI `e2e-bun-fetch-depth` proves the pass-through by asserting that a `fetch-depth: 0` checkout exposes more than one commit (#147).

### Changed

- `release-rust.yml`: with `glibc-floor`, a SHA-256 mismatch in the zig wheel now stops the release instead of falling back to the zig tarball. A mismatch means the pinned upstream content changed under the same version and needs human review; download failures still fall back to the tarball (#148).

### Fixed

- `release-rust.yml` and `self-ci.yml`: sha256-pinned tool downloads (zig, cargo-zigbuild, actionlint, zizmor and pinact) now use the private `$/actions/verified-download` composite, which accepts only HTTPS URLs, retries HTTP 403, 408, 429 and 5xx responses and network errors with bounded backoff inside a per-source hard time budget, caps each attempt (120 seconds by default, never more than the source time left), prints the successful attempt, and treats a checksum mismatch as terminal. `fixtures/gates/assert-gates.sh` and `fixtures/release/assert-job-log.sh` now share `fixtures/lib/github-api-retry.sh`, which retries only HTTP 429, 5xx and network errors (other 4xx fail immediately) and names the endpoint and last status after the final attempt (#148).

## [2.15.0] - 2026-11-26

### Added

- `release-rust.yml`: opt-in `glibc-floor`, the newest glibc symbol version (MAJOR.MINOR, e.g. `2.31`) the `*-unknown-linux-gnu` binaries may require (#138). `plan` validates it (MAJOR.MINOR within glibc 2.x and ≥ 2.17, the oldest glibc Rust supports; a gnu target must be present in `targets`). When set, both gnu targets build with `cargo zigbuild --release --locked --target <triple>.<floor>` instead of the apt cross toolchain — zig 0.17.1 (released 2026-11-02) installed from the official ziglang PyPI wheel (uploaded to PyPI 2026-11-05, published from codeberg.org/ziglang/zig-pypi) with the Fastly-mirror tarball as fallback, and cargo-zigbuild 0.24.1 (released 2026-11-04) from its GitHub release musl binary — each sha256-pinned. A `Check glibc floor` step then runs the private `$/actions/glibc-floor` composite, which fails the build when a binary needs a newer `GLIBC_x.y`; every variant is checked and `sbom` is unchanged. Under a floor `cross-packages` must stay at its default (plan fails closed — apt arm64 packages are built for Ubuntu 24.04's glibc 2.39 and cannot be linked under a lower floor), `cross-env` still applies to `aarch64-unknown-linux-gnu` without the gcc linker line, and the setup-rust cache key gains a `-glibc<floor>` suffix. The apt cross path is used only when the input is unset: callers that leave it empty get a byte-identical plan matrix — proven by `contract/release-rust-plan.test.ts` goldens generated from `0b8a72a` — and unchanged job, check, artifact and asset names.
- `actions/glibc-floor`: the composite behind `Check glibc floor`. It parses the version-needs blocks of `readelf --version-info` (version definitions and `GLIBC_PRIVATE` ignored), compares the newest `GLIBC_x.y` against the floor, and writes a `| Binary | Newest GLIBC | Floor | Result |` row to the step summary in both outcomes. `test.sh` exercises it against recorded readelf output — the nosfry v0.4.0 gnu assets, release-rust-built kobe gnu assets, a static musl binary, and a synthetic verneed+verdef file — plus usage errors, a failing readelf, and the summary table (#138).
- `release-rust.yml`: opt-in `smoke-image`, a digest-pinned container image (`<name>[:<tag>]@sha256:<64 hex>`) in which `smoke-command` runs for the `*-unknown-linux-gnu` targets via `docker run --rm --network none` with the extracted archive mounted read-only at `/smoke` and `--entrypoint` so the image's ENTRYPOINT/CMD cannot interfere; aarch64 still smokes natively on `ubuntu-24.04-arm` (#139). It requires `smoke-command` and a gnu target (plan fails closed otherwise); other targets and callers that leave it unset keep the host smoke, and the plan matrix never changes.
- `self-ci.yml`: the `e2e-release-rust-glibc` / `e2e-release-rust-glibc-verify` / `e2e-release-rust-glibc-arm-verify` set proves the floor end to end — (a) `Check glibc floor` ran and printed its verdict in every callee build (step conclusions via `fixtures/gates/assert-gates.sh`, the verdict line via `fixtures/release/assert-job-log.sh`), (b) the gnu smoke ran inside the pinned `debian:11` image (the container's os-release string appears only in the binary's `--probe` output in the smoke job logs), and (c) the check can fail: the same fixture built without a floor reports a GLIBC need newer than 2.31 and cannot start inside debian:11. The `fixture-bin` e2e fixture gains a `--probe` flag printing the `--version` line, `/etc/os-release`'s PRETTY_NAME, and `cross-env: applied|unset` (#138, #139, #140).

### Fixed

- `self-health.yml`: a workflow whose newest default-branch failure is followed by a successful `push` run on a tag is no longer listed. A workflow that moved from branch pushes to release tags (qntx/corx `Container`) kept its last branch failure forever.

## [2.14.0] - 2026-11-25

### Added

- `contract/release-assets.json` and `contract/release-assets.ts`: the machine-readable naming contract for the GitHub Release assets `release-rust.yml` publishes — `<bin>-<version>[-<variant>]-<target>.<ext>` plus `.sha256` / `.cdx.json` sidecars and the `SHA256SUMS` aggregate — with a reference parser, a `check` / `triples` CLI, and [docs/RELEASE-ASSETS.md](docs/RELEASE-ASSETS.md). Inside-namespace names that do not parse are loud drift, not skippable extras. A `layout` key lists the allowed binary locations inside an archive (`./<bin>` or `<stem>/<bin>`). qntx/sh vendors the file byte-for-byte (#129).
- `self-ci.yml`: the `tests` job typechecks and unit-tests the contract, including a drift guard that asserts `release-rust.yml`'s plan case-arm triples, `targets` description, and Package-step archive-extension rule cannot drift from the contract; `e2e-release-rust-verify` and `e2e-release-rust-targets-verify` now run the contract `check` CLI over every downloaded release asset (#129).
- `self-health.yml` (`Self / Health`): scheduled scan (`23 5 * * *`, `workflow_dispatch` with a `dry-run` input) that maintains one `Org health` issue listing the active workflows whose latest completed `push`/`schedule` run on the default branch is failing, with consecutive-failure counts and links to the newest failing run (#130).
- `deploy-cloudflare.yml` (`Deploy / Cloudflare`): reusable `wrangler deploy` / `wrangler versions upload` with a required pinned `wrangler-version`, newline-separated `args` (never eval'd), a job-level `environment` gate, and a `dry-run` mode that bundles without credentials (PR-safe). The Cloudflare token reaches only the wrangler step and only outside dry-run; outputs `version-id`/`url` are parsed from wrangler's ND-JSON output file. Self-CI dry-runs both commands against `fixtures/cloudflare-worker`; see `examples/deploy-cloudflare.yml` (#132).
- `release-rust.yml`: opt-in `variants` (newline-separated `name=<cargo feature flags>` builds per target, assets named `<bin>-<version>-<variant>-<target>`), `sbom` (CycloneDX `<stem>.cdx.json` per archive via pinned cargo-cyclonedx), `checksums-file` (aggregate `SHA256SUMS` asset), and `smoke-command` (per-archive smoke on the per-target runner before the release). All default off; callers that set none of them get unchanged jobs, check names, artifact names, and asset sets. Self-CI `e2e-release-rust-extras` exercises every new input and its verify job asserts the exact 18-file asset set, checksums, SBOM format, `--version` smoke output, and contract conformance (#131).
- `ci-bun.yml`: `node-version-file` (installs Node via `actions/setup-node` from a `.node-version`-style path relative to the repository root, after Bun) and `require-clean-tree` (a `clean-tree` gate after Extra scripts that fails the job when a CI step leaves uncommitted changes in tracked files — the bespoke "generated files are committed" `git diff --exit-code` pattern). Both default off; `fixtures/bun` gains a deterministic `gen` script + `.node-version`, exercised by new self-CI `e2e-bun-clean-tree` (#133).

### Changed

- `ci-go.yml` `golangci-lint-version` default `v2.13` → `v2.15` (golangci-lint v2.15.0, released 2026-10-16). Callers that pass the input are unaffected (#128).
- `ci-rust.yml` `each-feature` installs cargo-hack 0.6.46 (released 2026-11-01) instead of 0.6.45 (#128).
- Self-CI tooling: zizmor 1.30.1 → 1.32.0 (released 2026-11-02), pinact 5.0.0 → 5.0.2 (released 2026-10-25), both with updated archive SHA-256s. Newer zizmor 1.33.x is younger than the 7-day adoption window (#128).
- `ci-rust.yml`, `ci-bun.yml`, `ci-wasm.yml`: the gates inside job `ci` now run independently — each gate runs even when an earlier gate failed (still not when the run is cancelled), and a final `Gates` step writes a per-gate `| Gate | Result |` table to the step summary and fails the job with a `failed gates: …` error annotation. Setup steps still short-circuit: when a setup step fails, no gate runs. Dependent steps keep their prerequisite and are skipped when it failed — Test requires Build in `ci-rust` and `ci-bun` (`scripts` also needs the build), and `ci-wasm` keeps the `build:wasm` → dist check → `test:wasm`/`bench:wasm` chain. The verdict for existing callers is unchanged: the job passes iff every enabled gate passes (#127).
- `ci-wasm.yml`: the host fmt/clippy/test steps moved after Bun/Node setup and dependency install, so every setup step finishes before the first gate and a failing Rust gate can no longer skip `build:wasm`; the step order in the job log changed, the gate set did not (#127).
- `self-ci.yml`: new `gates-changed` job plus `e2e-rust-gates` / `e2e-rust-gates-verify` and `e2e-bun-gates` / `e2e-bun-gates-verify` pairs prove the independent-gate behaviour on `pull_request` runs that touch the gate-relevant files, using the intentionally-red `fixtures/rust-gates` and `fixtures/bun-gates` and `fixtures/gates/assert-gates.sh`. The aggregator also now checks the previously unguarded `e2e-wasm-c` result (#127).
- `contract/release-assets.json`: now byte-identical to qntx/sh's `apps/sh/contract/release-assets.json` (multi-line `layout.members` arrays); a new `.prettierignore` excludes it so `bun run format` cannot reflow it (#134).
- `docs/RELEASE-ASSETS.md`: the flat archive layout (`./<bin>` / `<bin>.exe` at the archive root) is named canonical — it is what `release-rust.yml` produces; the single-top-level-directory `<stem>/` layout is accepted only from releases made outside release-rust (#134).
- `contract/release-assets.test.ts`: the drift guard now executes the extracted `Package` run block with bash in a fixture directory and asserts the produced archives carry the canonical `layout.members` entry, with a mutation test proving the check bites (#134).
- `docs/CATALOGUE.md`: documents why the `stale.yml` / `repo-stale.yml` compatibility aliases remain (13 qntx-labs `@main` callers) and the code-search removal condition (#134).

### Fixed

- `release-rust.yml`: the workflow-level concurrency group now includes `artifact-prefix`. A run that called the workflow three or more times shared one group, which holds one running and one pending call, so the third call was cancelled (#131).

## [2.13.1] - 2026-10-26

### Fixed

- `ci-hermes.yml`: the Hermes build cache is keyed by the runner image OS (`ImageOS`) as well as the commit. The CLI links the image's libicu, so a binary cached on Ubuntu 24 failed on Ubuntu 26 with `libicuuc.so.74: cannot open shared object file` once `ubuntu-latest` migrated.

## [2.13.0] - 2026-10-24

### Added

- `release-rust.yml`: opt-in `x86_64-unknown-linux-musl` and `aarch64-unknown-linux-musl` triples for `targets` (not in the default five). Both build natively — x86_64 on `ubuntu-24.04`, aarch64 on `ubuntu-24.04-arm` — install `musl-tools` via `$/actions/apt-install`, and export `CC_<target>=musl-gcc` for crates with C code. Self-CI `e2e-release-rust` now builds both musl targets; `e2e-release-rust-verify` additionally asserts the x86_64 archive is statically linked (`file`) and runs, and `e2e-release-rust-musl-arm-verify` does the same for aarch64 on `ubuntu-24.04-arm` (#115).
- `release-rust.yml` job `release` publishes draft-first: the release is created as a draft with all assets attached, then published via `gh release edit --draft=false --latest=<true|false>` (`--latest=false` on prerelease tags). This is required for GitHub immutable releases and removes the window where "Latest" points at a release whose assets are still uploading. A re-run reuses an existing draft for the tag; an already-published release for the tag fails closed instead of mutating its assets (#115).

### Changed

- `release-rust.yml` Linux build runners pinned from `ubuntu-latest` to `ubuntu-24.04` (`ubuntu-24.04-arm` for `aarch64-unknown-linux-musl`), so the glibc floor of published binaries does not drift when `ubuntu-latest` migrates to Ubuntu 26 (#115).

## [2.12.0] - 2026-10-21

### Changed

- `publish-npm.yml` splits into two jobs (breaking for consumers that introspected job names): unprivileged `pack` (install, build, test, the `files` check, `npm pack`, upload of the tarball plus its GNU-format `.sha256`, named `npm-pack-<working-directory>`) and privileged `publish` (`id-token: write`), which only downloads the artifact, verifies the sha256, runs the already-published check, and executes `npm publish <tgz> --ignore-scripts` — no checkout, install or build on the OIDC side. `--ignore-scripts` is now unconditional (was wasm-only). Caller inputs are unchanged; `actions/publish-npm` now publishes a tarball and the build side lives in `actions/pack-npm` (both private). The publish job has a fixed 10 minute timeout (#113).

## [2.11.0] - 2026-10-21

### Added

- `publish-npm.yml` and `actions/publish-npm` input `artifact` (default `''`): downloads the named upload-artifact from the same run into `working-directory` before the publish steps, so a caller can ship prebuilt binaries produced by an earlier job (#112).
- `actions/publish-npm` checks every non-glob `files` entry exists (and every glob entry matches a path) before packing, so a package can no longer be published silently missing a declared file (#112).
- Self-CI e2e coverage: `e2e-publish-npm-artifact` publishes a fixture package whose `files` entry is provided only by the downloaded artifact (#112).

## [2.10.0] - 2026-10-19

### Added

- `release-rust.yml` input `targets` (default: all five supported triples): a `plan` job maps the whitespace-separated subset to the build matrix and fails closed on an unknown, duplicate, or empty list. `release` still `needs: build`, so a caller that does not support a platform drops its targets instead of a failing build blocking the release. The default leaves existing callers byte-for-byte unchanged (#108).
- `release-rust.yml` input `artifact-prefix` (default `dist`): sets the upload-artifact name prefix (`<prefix>-<target>`) so a run that calls the workflow for the same target more than once does not hit artifact-name conflicts — upload-artifact names are unique per run (#108).
- Self-CI e2e coverage: `e2e-release-rust-targets` drives `release-rust.yml` with `targets: x86_64-unknown-linux-gnu aarch64-apple-darwin` and `artifact-prefix: subset`, and `e2e-release-rust-targets-verify` downloads the `subset-*` artifacts and asserts the asset set is exactly the two requested targets (a `.tar.gz` and a `.sha256` each, nothing else). Both jobs carry the same never-on-tags guard as the existing release e2e pair (#108).

## [2.9.0] - 2026-10-11

### Added

- `actions/setup-wasm`, `ci-wasm.yml`, `publish-npm.yml` and `actions/publish-npm` input `language` (`rust` default, or `c`): in `c` mode the wasm toolchain is apt `clang lld llvm` plus the CC/AR/CFLAGS export only — Rust install, the cdylib check, wasm-bindgen-cli, and the `cargo-directory`/`targets`/`components`/`cache-key` inputs are ignored. `ci-wasm.yml` fails fast when `language: c` is combined with `rust-checks: true`. The package and dist contracts are language-agnostic and run unchanged in both modes (#103).
- Self-CI e2e coverage: `e2e-wasm-c` and `e2e-publish-npm-wasm-c` drive the C mode against the new `fixtures/wasm-c` package (a C file compiled by clang into `dist/*.wasm`, exercising `build:wasm`, `test:wasm`, and the publish dry-run path) (#103).

## [2.8.2] - 2026-10-10

### Fixed

- `release-rust.yml` `.sha256` files now carry the canonical GNU text format `<hash>  <name>` with the bare asset name instead of the `dist/` path, so consumers can run `sha256sum -c <asset>.sha256` in the download directory (previously it failed with "No such file or directory"; Windows Git Bash also prefixed the path with `*`). The Package step self-verifies the checksum it just wrote, so a regression fails the release build instead of shipping a broken checksum file (#101).

### Added

- `release-rust.yml` input `working-directory` (default `'.'`): the toolchain is resolved from its `rust-toolchain` file (targets are added to that toolchain), Build and Package run in it, and `dist/` is rooted inside it. The default leaves existing callers byte-for-byte unchanged.
- Self-CI e2e coverage: `e2e-release-rust` drives `release-rust.yml` against the new standalone `fixtures/release` workspace (`fixture-bin`), and `e2e-release-rust-verify` downloads the merged `dist-*` artifacts and verifies every `*.sha256` with both `sha256sum -c` and `shasum -a 256 -c` as a consumer would. Both jobs are gated to never run on tag refs, so a GitHub Release can never be created from Self / CI.

## [2.8.1] - 2026-10-10

### Fixed

- `publish-npm.yml` bun Test step runs `bun run test` when `package.json` declares `scripts.test` (the `ci-bun.yml` contract); raw `bun test` via the file heuristic remains the fallback only when no script exists. Publishing a bun package previously always used Bun's built-in runner, which failed `@qntx/nostr` whose tests run under `vp test`. `fixtures/npm` declares a `test` script with an env marker so `e2e-publish-npm` covers the script path (#99).

## [2.8.0] - 2026-10-09

### Added

- `ci-rust.yml` input `each-feature` (default `false`): after Test, `cargo hack check --each-feature --no-dev-deps` runs once per `packages` entry with `-p <pkg>`, or with `--workspace` when `packages` is empty — proving every feature compiles alone. cargo-hack installs with `cargo install --locked` at a pinned version.
- `ci-rust.yml` and `ci-rust-cross.yml` `features` accepts a fourth form, `--no-default-features --features <list>` (the three existing forms are unchanged).
- Self-CI e2e coverage: `e2e-rust-each-feature` (new `fixtures/rust` member `fixture-c` with two independent non-default features, run with `features: '--no-default-features --features alpha,beta'` + `each-feature: true` + `packages: fixture-c`) and `e2e-cross-features` (`fixture-cross` built for `wasm32-unknown-unknown` with `features: '--no-default-features --features itoa'`).

## [2.7.0] - 2026-10-09

### Added

- `ci-rust-fuzz.yml` (`CI / Rust fuzz`): a `plan` job resolves cargo-fuzz targets (the `targets` input, or every `fuzz_targets/*.rs` stem) and a `fuzz` matrix job runs each target time-boxed on nightly with a pinned cargo-fuzz (`cargo-fuzz-version`, default `0.13.2`), seeded from the committed corpus. Crash artifacts upload on failure; corpus growth is never uploaded. Inputs: `fuzz-directory`, `targets`, `max-total-time`, `timeout`, `rss-limit-mb`, `rust-version` (nightly only), `cargo-fuzz-version`, `apt-packages`.
- `ci-bun.yml` inputs `rust` (install the toolchain from the working-directory `rust-toolchain.toml` before dependencies), `scripts`, and `scripts-directory` (package scripts run with `bun run` after Test, same contract as `ci-wasm.yml`). Defaults leave existing callers unchanged.
- Self-CI e2e coverage: `e2e-fuzz` (`fixtures/fuzz`) and `e2e-bun-rust` (`fixtures/bun` with a tiny cargo crate driven by a package script).

## [2.6.0] - 2026-10-08

### Added

- `ci-wasm.yml` input `scripts-directory`: the Extra scripts step runs there instead of `working-directory` when set.
- `ci-rust.yml` input `packages`: when set, clippy, build, test, and doc run once per package with `-p <pkg>` — separate invocations prevent Cargo feature unification across workspace members. `fmt` and `deny` stay workspace-wide.
- Self-CI e2e coverage for both inputs: `e2e-wasm-scripts-dir` (marker-proving scripts fixture under `fixtures/wasm/scripts`) and `e2e-rust-packages` (`fixtures/rust` minimal-mode test that workspace-wide `--no-default-features` would silently mask).

## [2.5.1] - 2026-10-08

### Changed

- Dependency refresh: `dtolnay/rust-toolchain` pin, `zizmor` 1.29.0 → 1.30.1, `pinact` 4.1.1 → 5.0.0 (CLI now rejects single-dash long flags; all call sites already use `--`), `prettier` ^3.9.9, `markdownlint-cli2` 0.23.3, `js-yaml` 5.4.2, `typescript` 7.0.2 (tsgo) in `actions/validate-docs-tree` and `fixtures/bun`.

## [2.5.0] - 2026-10-08

### Fixed

- `publish-npm.yml` gains a `dist-export` input (`./wasm` default, `.` for a dedicated wasm package) forwarded to both `setup-wasm` calls; without it the package contract check hardcoded `./wasm` and a dedicated wasm package could not be published.

### Added

- `publish-npm.yml` `dry-run` input: runs every step as usual but publishes with `npm publish --dry-run` (no `--provenance`; the OIDC token is unused and the npm >= 11.5.1 gate is skipped).
- `e2e-publish-npm` (`fixtures/npm`, scoped fixture name) and `e2e-publish-npm-wasm` (`fixtures/wasm` with `wasm: true`, `dist-export: .`) in Self / CI cover the publish paths end to end.

## [2.4.0] - 2026-10-08

### Changed

- `publish-npm` skips `npm publish` when the package version is already on the registry (rerun after a partial release, or a first version published by hand before trusted publishing can be configured). Any `npm view` failure other than 404 fails the job.

## [2.3.0] - 2026-10-08

### Changed

- `ci-bun.yml` Test runs `bun run test` when `scripts.test` is defined; the file heuristic + `bun test` is only the fallback. The heuristic cannot see monorepo tests (`packages/*/tests/*`) and could run a different runner than the declared script.
- `setup-wasm` package contract drops the single-package `./wasm` layout rules (`exports["."]` must not be wasm, `scripts.build` must not run the wasm build, `prepublishOnly` must equal `<pm> run build:wasm`). `dist-export` accepts `.` for a dedicated wasm package whose root export is the loader. Kept: `files` containing `dist` (with the allowed-entries rule), `sideEffects` `**/*.wasm`, `build:wasm`/`test:wasm` scripts, no `install`/`postinstall`/`prepublish`, `devEngines.packageManager` consistency, dist-export resolving under `dist/` with at least one `dist/*.wasm`.
- `fixtures/bun` is a Bun workspace (`packages/hello`) so `e2e-bun` exercises the `bun run test` script path in a monorepo. `fixtures/wasm` is now the dedicated-package shape (root export is the wasm loader) with `e2e-wasm` `dist-export: .`.

## [2.2.0] - 2026-10-08

### Changed

- `publish-npm.yml` is OIDC trusted-publishing only: the `route` job and token `publish` job are deleted; one job `publish` keeps check-run `{caller} / publish`. `NPM_TOKEN`, `registry-url`, and `provenance` are removed; publish always passes `--provenance` and asserts npm >= 11.5.1 (default `node-version: '24'` ships it).
- `publish-pypi.yml` is token-only: the `route` job and OIDC job are deleted; one job `publish`, `PYPI_TOKEN` becomes required, `attestations` is removed. PyPI trusted publishing cannot reach cross-repo reusable workflows (pypi/warehouse#11096).
- `.github/dependabot.yml`: every ecosystem gains `cooldown: default-days: 7` and a `minor`+`patch` `groups` entry so the open-PR limit stops new updates from being blocked.

### Added

- `examples/dependabot.yml` consumer template: `bun`, `npm`, `cargo`, `github-actions` with `cooldown: default-days: 7` and `minor`+`patch` groups, weekly.

## [2.1.0] - 2026-10-07

### Changed

- `github/codeql-action/upload-sarif` `v4.38.0`.
- Website URL is `.org` (#29).
- `ops-dependabot` retries `gh pr merge` up to five times when the base branch was modified (#31).
- `ops-dependabot` used GraphQL `enablePullRequestAutoMerge` on `pull_request` (#32), treated `UNSTABLE` as a notice (#33), and introduced a schedule sweep that squash-merges when non-self checks are green (#34). That `pull_request` arm is deleted. The composite always sweeps on `schedule` / `workflow_dispatch`.
- `ops-dependabot` lists Dependabot PR numbers then views one PR at a time so a 50-PR `statusCheckRollup` query cannot exceed GraphQL's 500k node cap (#35).
- `gh pr merge` uses `--repo` and does not pass `--delete-branch` (this action does not checkout) (#36).
- `version-update:lockfile-only` is allowed when `allow-patch` is true (same rank as patch). Bare `lockfile-only` stays unhandled.
- Empty-rollup grace is 900 seconds.
- GraphQL `mergeStateStatus: BEHIND` waits (`wait:behind`); `UNKNOWN` waits (`wait:unknown`). `BLOCKED` stays `skip:BLOCKED`. This workflow never merges required-review PRs. No REST merge, no `--admin`.
- Caller contract: `on: schedule` (`0 4 * * *`) + `workflow_dispatch` only. Drop `pull_request` and any `dependabot[bot]`-only `if:`. Leftover PR runs skip and must not share the sweep concurrency group.
- `ops-dependabot` permission contract: `checks: read` + `actions: read` on caller and callee. Callers schedule daily `0 4 * * *` (04:00 UTC). `statusCheckRollup` GraphQL 403 remains fail and continues later PRs.
- README: `ops-dependabot` cancels overlapping sweeps.
- PR template: document breaks in `docs/MIGRATION.md` and `CHANGELOG.md`; no shims / no dual contracts.
- `ops-sync` jails canonical `.git` / `.github` path segments after `realpath`, not only `$root/.git` / `$root/.github`.
- `scorecard` checkout is `$/actions/hardened-checkout`.
- `ci-docs.yml` no longer identity-checkouts this repository or jails `docs-path` in Python. `$/actions/validate-docs-tree` is self-contained (`package.json` + lockfile; `bun install` at `github.action_path`).
- `stale.yml` and `repo-stale.yml` stay as `workflow_call` forwards to `ops-stale.yml` so unmigrated `@main` callers do not 404. Not a public API. New callers use `ops-stale.yml@v2`.
- Pin every public callee at `@v2` (moving) or `@v2.x.y` (immutable). `v2` moves only to published `v2.x.y` release commits; `v2.0.0` remains a historical immutable tag. Releases are cut by pushing an annotated `vX.Y.Z` tag on a `main` commit.
- `Self / Release` on `vX.Y.Z` push validates the tag (annotated, reachable from `origin/main`), calls `release.yml`, then force-moves annotated `v<major>` to the release commit and verifies the peeled SHA.
- `Self / Retag` is rollback-only: required `tag` input must be an existing annotated `vX.Y.Z` on origin; `v<major>` moves to that tag's commit. The move-to-`origin/main` behaviour is removed.
- `ops-dependabot` sweep: a failed merge is `fail:merge <reason>` and later PRs still run; the job exits non-zero if any PR failed (reported from production 2026-10-07).
- `ops-dependabot` splits `wait:checks` into `wait:checks-pending` and `blocked:checks-failed`, and writes a per-PR decision table to the step summary.
- `ops-dependabot` skips PRs touching `.github/workflows/` as `skip:needs-workflows-token` unless the caller passes `TOKEN` (`github.token` can never hold `workflows` write).
- `ops-dependabot` reports SHA-only `github-actions` bumps as `skip:digest-update <name>` instead of `skip:unhandled-update-type`; they are never auto-merged.
- `ci-*.yml` callees drop workflow-level `concurrency`; callers own `concurrency` (#77). deploy/publish/release/ops callee groups gain `${{ github.workflow }}`.
- `ci-rust.yml` inputs `doc` and `package-check` (#77). `rust-version` default `''` honours `rust-toolchain.toml`/`rust-toolchain` in `working-directory`, else `stable` (#77, #78 fixture coverage).
- `setup-rust` resolves the toolchain in `working-directory` (walks up to `GITHUB_WORKSPACE`), installs `rustup toolchain install` (rustup >= 1.28) or dtolnay, and exports `RUSTUP_TOOLCHAIN` for explicit `rust-version` (#77). `channel.sh` is deleted; `toolchain-file` is a deprecated no-op; outputs are `toolchain`/`rustc` (`channel` aliases `toolchain`); rust-cache gets `workspaces: <working-directory>`.
- `ci-wasm.yml` inputs `rust-checks` (skip fmt/clippy/test), `scripts` (extra package scripts after test/bench), `dist-export` (#78). Package-manager blocks collapse to `"$PM" run`.
- `setup-wasm` skips `wasm-bindgen-cli` when `Cargo.lock` has no `wasm-bindgen` (`lockver.sh` reports `absent`), and checks `dist-export` instead of a hard-coded `./wasm` (#78).
- `publish-crates` drops inline fmt/clippy/build/test (`cargo publish` verifies the build; CI gates the tag) and adds `dry-run` (#78). Dry-run is one `cargo publish -p <each> --locked --dry-run` call so unpublished path deps resolve, and does not need `CARGO_REGISTRY_TOKEN`.
- `release.yml` merges the two download steps (`pattern: ''` is falsy in `actions/download-artifact`) (#78).

### Fixed

- `ops-dependabot`: `gh pr merge` conflicts and exhausted `Base branch was modified` retries wait for the next sweep instead of failing the job.

- `ops-dependabot`: `gh pr merge` conflicts and exhausted `Base branch was modified` retries wait for the next sweep instead of failing the job.
- `dependabot.yml`: use the existing `github_actions` label. Drop `github-actions` and `javascript` (those labels are not in this repository).
- `publish-pypi` checks the dist with `uvx twine` instead of `uv pip install --system twine`, which fails on PEP 668 externally-managed CPython from `setup-uv`.
- `publish-pypi` uploads with `uv publish` instead of `pypa/gh-action-pypi-publish`. Nested Docker actions resolve to `ghcr.io/qntx/workflows:<sha>` and 403.
- `publish-pypi` does not export empty `UV_PUBLISH_URL`; uv treats `''` as an invalid `--publish-url`.
- `setup-wasm` `check-pkg.sh` accepts `files` containing `dist`, `dist/` paths, and top-level `LICEN[CS]E`/`COPYING`/`NOTICE`/`README`/`CHANGELOG` files; anything else is rejected with the offending entry named (#76).

### Added

- `ci-rust-cross.yml` (`CI / Rust cross`, jobs `plan` + `build`): required `targets`/`packages`, `features`, `forbid-deps`, per-target toolchain (wasm32 via `clang`/`lld`, android via `cargo-ndk`, iOS plain `cargo build`) (#78).
- `ci-hermes.yml` (`CI / Hermes`): cached Hermes build pinned by `hermes-commit`, then `bun run <script>` with `HERMES` (#78).
- `ops-dependabot-enable` input `custom-token` flags that `github-token` is caller-supplied.
- `fixtures/{rust,bun,wasm,cross,hermes}` workspaces and `self-ci.yml` `e2e-*` jobs exercise the public workflows for real (#77, #78).
- `setup-rust` input `toolchain-file` (default false) parses `channel` from `rust-toolchain.toml` or a one-line `rust-toolchain` and passes it to dtolnay. Private composite `actions/setup-wasm` installs that toolchain, `wasm-bindgen-cli` from `Cargo.lock`, and the wasm package contract.
- `ci-docs.yml`: reusable Fumadocs library-tree validator (`docs / ci`). Callers must not set `jobs.docs.name`. Implementation is `$/actions/validate-docs-tree` after checkout and setup-bun. Path jail is TypeScript `resolveDocsRoot`. Local/fan-in CLI: `bun install --frozen-lockfile` in `actions/validate-docs-tree`, then `bun validate-docs-tree.ts <docs-dir> --lint`. Root lockfile is repo-dev only.
- `ci-wasm.yml` (`CI / WASM`, job id `ci`): wasm32 toolchain, host fmt/clippy/test, `build:wasm`, `test:wasm`, optional `bench:wasm`. Debian runner. `timeout-minutes` default 30.
- `publish-npm` inputs `wasm` (default false) and `cargo-directory`. Wasm runs `build:wasm` once and `npm publish --ignore-scripts`. Callers set `timeout-minutes` to 30. Default timeout stays 15. Token provenance stays false; OIDC provenance stays true.

### Removed

- `ops-docs-fan-in.yml`. Public-docs fan-in is a `qntx/docs` workflow, not a reusable callee.
- `ops-dependabot` `pull_request` / `pull_request_target` job arm, `dependabot/fetch-metadata`, and composite inputs `pr-labels`, `update-type`, `actor`, `pr-node-id`, `event-name`.

## [2.0.0] - 2026-08-28

Breaking rewrite of the reusable workflow platform. No compatibility shims. Old filenames are deleted. Ops cuts annotated `v2.0.0` and retags `v2`. Pin CI and ops at `@v2`. Pin publish, release, and deploy at `@v2.0.0`.

### Removed

- `gen-openapi-client.yml`. OpenAPI client generation is gone. No `PAT_TOKEN`, no GitHub App, no `gen-` prefix, no replacement workflow.
- `publish-npm-bun.yml`. Call `publish-npm.yml` with `package-manager: bun`.
- `container-build.yml`. Call `publish-container.yml`.
- `repo-stale.yml` and `stale.yml`. Call `ops-stale.yml`. This repository's cron is `self-stale.yml`.
- `repo-sync-folder.yml`. Call `ops-sync.yml`.
- `ci-cpp.yml` and `ci-dart.yml`. No replacement.
- Restored-name shims were never added. Already-deleted `python.yml`, `python-publish.yml`, and `docker.yml` stay deleted (`ci-python.yml`, `publish-pypi.yml`, `publish-container.yml`).

### Changed

- `publish-npm` disables `setup-node` cache for bun because empty-string is falsy (the old `== bun && '' || pm` evaluated to `bun`).
- Public `name:` is `<Layer> / <Subject>` (`Release` is the only layer-only name).
- CI job id is `ci` (was `build` or `check`). Publish check-run right half is `publish`. Token vs OIDC (and container attest vs not) are mutex jobs that both set `name: publish`. Callee `jobs.<id>.name` is otherwise unset except `release-rust.yml` `Build ${{ matrix.target }}` and the `self-ci.yml` aggregator `Self / CI`.
- Version inputs are `{tool}-version`. `toolchain` → `rust-version`.
- Secrets are `SCREAMING_SNAKE`. `PYPI_API_TOKEN` → `PYPI_TOKEN`. Sync `token` → `SYNC_TOKEN`. Container `registry-username` / `registry-password` → `REGISTRY_USERNAME` / `REGISTRY_PASSWORD`.
- `foundry-profile` default is `ci` (was `default`).
- `submodules` default is `false` on every `ci-*`. Foundry callers with `lib/` must pass `submodules: true`.
- Node `package-manager` default is `npm` and is not auto-detected.
- `ci-node` default `node-versions` is `["22", "24"]` (drops Node 20). Breaking.
- `bun-version` default is `1.4`. `latest` is not a default.
- `golangci-lint-version` default is `v2.13` (v9 rejects `v2`).
- Container default platforms are `linux/amd64,linux/arm64`. `attest` default is `true`. `push: true` runs job `publish` (attest) or `push` (`attest: false`); `push: false` runs `build`.
- npm/PyPI: token job requests only `contents: read`. OIDC job requests `id-token` (PyPI also `attestations`). Token-only callers that omit `id-token` can run. Empty token is OIDC.
- `ops-stale.yml` is `workflow_call` only. Callers own `schedule`.
- Third-party `uses:` are SHA-pinned (`owner/repo@<40-char-sha> # tag`). Same-repository references use `$/` with no `@ref`.
- Concurrency groups are `qntx-workflows-<stem>-${{ github.repository }}-${{ github.ref }}`, not `${{ github.workflow }}`. Pages and MkDocs groups are distinct.
- Nested `uses:` jobs no longer set `timeout-minutes`. `self-release.yml` matches `v*.*.*` only.
- `ops-sync` rejects source or dest under `.git`/`.github`. rsync also excludes those names. Default dest `.` remains valid. Root sync has no `--delete`.
- Empty `cliff-config` omits the git-cliff `config` key so the action default `cliff.toml` applies.
- `parse-env-block` allowlists build/cross keys only (`CARGO_TARGET_*_LINKER` / `*_RUNNER` / `*_RUSTFLAGS` / `*_RUSTDOCFLAGS` / `*_AR`, `CC`/`CXX`/`*FLAGS`, `RUSTFLAGS`, …).
- `ci-rust` `deny: true` fail-closes on non-Linux. `features` is a flag allowlist (argv/glob, not shell).
- `CARGO_REGISTRY_TOKEN` is set only on the crates publish step.
- `release-rust` prerelease tags set `prerelease` and skip `make_latest`.
- `self-retag` requires `target` major to match `major` and writes an annotated `vN`.
- Dependabot `directories` includes `/` and `/actions/*`.
- zizmor and scorecard SARIF uploads skip fork PRs.
- `hardened-checkout` omits `sparse-checkout` when the value is empty or `.` (non-cone `.` is an empty tree).
- Auto prerelease now requires a hyphen before the token; `-prefix`/`-prepare`/`-arch` are stable; `rc1` still prerelease.

### Added

- `actions/publish-npm` and `actions/publish-pypi` (private). Called from mutex jobs in the public workflows.
- `ci-rust.yml` input `deny` (default `false`) runs `cargo-deny check` when the crate has `deny.toml`.
- `publish-npm.yml` `install-directory` (default `.`) for workspace install and lockfile cache. `working-directory` is the package that is built, tested, and published.
- `setup-uv` v10.0.1 and `codeql-action` v4.37.9.
- `publish-container.yml` (replaces `container-build.yml` / `docker.yml`).
- `ops-stale.yml`, `ops-sync.yml`, `ops-dependabot.yml`.
- `self-ci.yml`, `self-stale.yml`, `self-dependabot.yml`, `self-retag.yml`.
- Private composites under `actions/` (`hardened-checkout`, `apt-install`, `setup-rust`, `parse-env-block`, `protect-sync-path`, `run-trusted-command`, `publish-crates`).
- `docs/CATALOGUE.md`, `docs/CONSUMERS.md`, `docs/MIGRATION.md`, `examples/`.
- `cliff.toml` for git-cliff (conventional commits).
