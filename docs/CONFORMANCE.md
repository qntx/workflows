# Conformance

`ci-conformance.yml` (`CI / Conformance`) checks a caller repository against the organization configuration standard. Inputs and job naming are in [CATALOGUE.md](CATALOGUE.md); the machine-readable exact versions are in [actions/conformance/versions.json](../actions/conformance/versions.json), and the canonical Rust templates are in [actions/conformance/templates/rust/](../actions/conformance/templates/rust/).

## Checks

- `pinned-uses`: every non-local `uses:` in `.github/workflows/*.yml` and every `action.yml` is pinned to a 40-character lowercase commit SHA with a same-line full `vX.Y.Z` version comment; `docker://` uses need a SHA-256 digest.
- `dependabot`: `github-actions` covers `/` and each action directory; `bun`, `npm`, `cargo`, `uv`, `gomod`, and `rust-toolchain` cover each directory holding their lockfile or manifest.
- `lockfiles`: root `package.json`, `Cargo.toml`, and `pyproject.toml` have their corresponding committed lockfiles; no lockfile is uncommitted; `bun.lockb` is not used.
- `version-files`: `.bun-version`, Bun `packageManager`/`devEngines.packageManager`, `.node-version`, `.python-version`, `rust-toolchain.toml`, and `.github/nightly-toolchain` are exact and equal `versions.json`.
- `license`: the license files required by the selected `license-policy` identify as the required license.
- `required-files`: `AGENTS.md` exists at the repository root. `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `SUPPORT.md`, `FUNDING.yml`, and issue or pull-request templates are not required locally because the qntx/.github repository supplies those organization defaults; local copies remain allowed.
- `readme-style`: `README.md` exists at the repository root; its first line is the `<!-- markdownlint-disable MD033 MD041 -->` sentinel; its first heading is a non-empty level-one `# <name>` title with only blank space and HTML comments before it; the title is the only level-one heading and equals the `repository-name` input when that input is set; the only level-two section heading is `## License` (any other level-two heading, including a setext heading, is a finding, and a setext `License` section counts for license consistency but is itself a finding) and no heading below level two may appear; the file ends with the exact QuantX footer block (`---`, `<div align="center">`, the `A **[QuantX](https://qntx.org)** …` line, the `qntx.svg` logo link, `Code is law. We write both.`, `</div>`) followed only by blank space and HTML comments, where the project line reads `open-source project.` for `repository-visibility: public` and `project.` for `private` (unset visibility accepts either); and the `## License` section exists exactly when at least one root `LICENSE*` file exists. Heading text inside HTML comments, HTML blocks, and fenced code blocks is ignored.
- `symlinks`: a tracked symlink (or any symlink in a non-git working-tree scan) that resolves outside the repository root is reported and never followed. Configuration symlinks inside the root are not read either; the check that owns the configuration reports the symlink instead.
- `tsconfig`: the root `extends` chain reaches `@qntx/tsconfig/configs/strictest.json` exactly once.
- `oxc-presets`: a Vite+ or oxlint/oxfmt configuration imports `@qntx/oxlint` and `@qntx/oxfmt`.
- `typescript-packages`: `typescript`, `@qntx/tsconfig`, `@qntx/oxlint`, and `@qntx/oxfmt` are declared at the root and pinned to `versions.json` (`catalog:` references are resolved).
- `rustfmt`: `rustfmt.toml` equals the template.
- `clippy`: template keys equal, `disallowed-methods` and `doc-valid-idents` may only grow, and only `disallowed-types` may be added.
- `workspace-lints`: every template lint is at least as strict with the same priority, and every workspace member sets `[lints] workspace = true`.
- `cargo-deny`: template keys equal and `licenses.allow` is a subset of the template. `advisories.db-path` and `advisories.db-urls` are local cache/source choices and are ignored.
- `exceptions`: the exceptions file itself is valid, current, narrow, and still in use.

The checker inventories tracked files with `git ls-files` inside a git work tree. Outside git it uses the working tree and reports that fact. It never reads file content through a symlink, never descends into a symlinked directory, and does not include symlink target paths or target content in findings, annotations, or reports.

## Strictness and reports

`strictness: report` (the default) writes findings to the step summary, warning annotations, and the report artifact and exits zero even with findings. `strictness: enforce` turns annotations into errors and exits 1 when any finding is not excepted. Usage and runtime errors — invalid enum values, a missing or escaping root, an invalid exceptions path, or a failed git inventory inside a work tree — exit 2 in both modes.

The uploaded artifact is `conformance-report-<slug>`, where `<slug>` is the `working-directory` with characters outside `A-Za-z0-9._-` replaced by `-`, repeated `-` collapsed, and leading/trailing `-` and `.` trimmed. An empty or `.` working directory uses `root`. The artifact contains `report.md` and `report.json`.

## Release kinds

`release-kinds` records what the repository releases: a comma-separated list without spaces drawn from `none`, `npm`, `pypi`, `crates`, `binary`, `container`, and `application`. The default `none` records that the repository releases nothing and may not be combined with another kind. Empty entries, duplicates, unknown kinds, and `none` combined with another kind are usage errors (exit 2). The parsed set is written to `report.md` and recorded as an array in `report.json`; no check depends on it yet.

A repository that publishes to several registries in lockstep lists every kind — the qntx/nostr and qntx/erc8004 shape releases npm packages and Rust crates together:

```yaml
jobs:
  conformance:
    # release-kinds is new in v4.0.0; the pin is the v4.0.0 release commit.
    # v3.x releases have the scalar release-kind input instead.
    uses: qntx/workflows/.github/workflows/ci-conformance.yml@97f588fd85fe4c68c91ae4072ea6a80a30469400 # v4.0.0
    permissions:
      contents: read
    with:
      languages: both
      license-policy: rust-dual
      release-kinds: 'npm,crates'
```

## Exceptions

Owner-approved exceptions live in a YAML file in the caller, passed with the `exceptions` input as a path relative to `working-directory`:

```yaml
exceptions:
  - check: dependabot
    path: fixtures/example/Cargo.lock
    reason: Test fixtures are not shipped packages.
    expires: 2027-06-14
```

Every entry requires non-empty `check`, `path`, `reason`, and `expires` strings. `check` must be a known check other than `exceptions`. `path` is repository-relative: no leading `/`, no `..` segment, no backslash, and no bracket, brace, or negation operators. A concrete path is valid. A glob is valid only when every directory segment is literal and only the final segment contains `*` or `?`; recursive `**` segments, wildcard directory segments, root-level globs, and match-everything patterns such as `*`, `**`, `**/*`, `*/**`, and `?*` are invalid. Duplicate `(check, path)` entries are invalid. `expires` is a valid `YYYY-MM-DD` date, may not already be expired, and may be at most 180 days after the run date (exactly 180 days is valid). Expired, malformed, over-long, unknown-check, duplicate, and stale entries are `exceptions` findings and are not applied.

An applied exception is never silent: the run emits one notice annotation per entry, the summary has an `Applied exceptions` table with the entry, check, path, matched count, expiry, and reason, and `report.json` has a top-level `exceptions` array in addition to `results[].excepted`. A symlinked exceptions file is not read.

## Version data

[actions/conformance/versions.json](../actions/conformance/versions.json) is the single machine-readable source for exact target versions: Bun, Node.js, Python, uv, Rust stable, the fuzzing nightly, TypeScript, `@qntx/tsconfig`, `@qntx/oxlint`, and `@qntx/oxfmt`. The reusable workflows read toolchain defaults from it where their runtime allows; uv pins cannot read JSON in `astral-sh/setup-uv` and are instead checked against it by tests. Conformance compares caller version files and package pins with it.

## Follow-ups not covered by v1

The organization standard also calls for these checks, but they are not implemented in conformance v1:

- Dependabot shape: weekly cadence, `cooldown.default-days: 7`, and `*-minor-patch` update groups.
- Rust `edition = 2024`, `resolver = 3`, and workspace `rust-version`/MSRV (the MSRV is not in `versions.json`).
- TypeScript root `"type": "module"`, standard `lint`/`typecheck`/`build`/`test` scripts, and Vite+/vite alias pins.
- README wording quality, exact sentence count, and `## License` body wording; the mechanical sentinel, title, section, footer, and license-consistency rules are covered by `readme-style`. Kept license wording exceptions (for example an upstream-required `## Acknowledgements` or a vendored-license paragraph) are handled through the exceptions file.
- `ci.yml` entry naming, CODEOWNERS, `.gitattributes`, `.editorconfig`, markdownlint, and commit subject length.
- `release-kinds` is validated and recorded but no check uses it yet.
