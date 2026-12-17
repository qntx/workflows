# AGENTS.md

Reusable GitHub Actions workflows and private composite actions for QuantX repositories.

## Layout

- `.github/workflows/`: public reusable workflows (`ci-*`, `publish-*`, `release*`, `deploy-*`, `ops-*`) and this repository's own `self-*` workflows.
- `actions/`: private composite actions used through `$/actions/<name>`; not a consumer API.
- `actions/conformance/`: the conformance checker, `versions.json` (exact target versions) and `templates/rust/`.
- `contract/`: machine-readable release-asset contract and its tests.
- `fixtures/`: inputs for the self-CI end-to-end jobs and the conformance tests.
- `examples/`: caller workflows.
- `docs/`: consumer documentation.

## Rules

- Naming, inputs and job ids: [docs/CATALOGUE.md](docs/CATALOGUE.md).
- Pinning and Dependabot: [docs/PINNING.md](docs/PINNING.md).
- Threat model, `uses:` pinning and script-injection rules: [SECURITY.md](SECURITY.md).
- Exact versions: [actions/conformance/versions.json](actions/conformance/versions.json) is the single source; change toolchain defaults there and in the code the self-tests check against it.
- Record every user-visible change under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).

## Local gate

Run from the repository root. `Self / CI` runs the same checks. `just zizmor` audits everything under `actions/`, so run it before `just test` and `just typecheck` create `actions/*/node_modules`.

```bash
bun install --frozen-lockfile
bun run format:check
bun run markdownlint
just actionlint
just zizmor
GITHUB_TOKEN="$(gh auth token)" just pinact
just test-composites
just typecheck
just test
bun actions/conformance/conformance.ts --root . --languages none --release-kinds none --license-policy ts-mit --strictness report --exceptions .github/conformance-exceptions.yml
```

## Release

1. Open a release PR that moves `## [Unreleased]` in `CHANGELOG.md` to `## [X.Y.Z] - YYYY-MM-DD`.
2. After it merges, push an annotated `vX.Y.Z` tag on that `main` commit (see "Releasing" in [docs/CATALOGUE.md](docs/CATALOGUE.md)).
3. `Self / Release` validates the tag, publishes the GitHub Release, and moves the `v<major>` alias to the release commit. `Self / Retag` (protected `retag` environment) only rolls the alias back to an existing release.
