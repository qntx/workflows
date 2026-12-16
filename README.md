<!-- markdownlint-disable MD033 MD041 -->

# workflows

Reusable GitHub Actions workflows for QuantX repositories.

User documentation lives in [docs/](docs/); changes are tracked in [CHANGELOG.md](CHANGELOG.md).

## Pinning

Consumers pin the full commit hash of a published `vX.Y.Z` release with the release version in a same-line comment, and keep the pin current with Dependabot. The moving major tag `v<major>` (now `v3`) is a release alias and rollback mechanism, not a consumer pin. See [docs/PINNING.md](docs/PINNING.md) and [SECURITY.md](SECURITY.md).

## Conformance

`ci-conformance.yml` (`CI / Conformance`) checks a caller repository against the organization configuration standard: SHA-pinned `uses:` with version comments, Dependabot coverage, committed lockfiles, exact version files, license type, `SECURITY.md` and `AGENTS.md`, and the TypeScript (`@qntx/tsconfig`, `@qntx/oxlint`, `@qntx/oxfmt`) or Rust (`rustfmt.toml`, `clippy.toml`, workspace lints, `deny.toml`) configuration. It parses TOML, JSON and YAML rather than matching text. `strictness: report` (default) writes findings to the job summary and the `conformance-report` artifact and passes; `strictness: enforce` fails on any finding. Owner-approved exceptions live in a dated YAML file in the caller:

```yaml
exceptions:
  - check: dependabot
    path: fixtures/**
    reason: Test fixtures are not shipped packages.
    expires: 2027-06-30
```

Threat models, architecture and legal choices stay with review. Inputs and the full check list are in [docs/CATALOGUE.md](docs/CATALOGUE.md).

## Version data

[actions/conformance/versions.json](actions/conformance/versions.json) is the single machine-readable source for exact target versions: Bun, Node.js, Python, uv, Rust stable, the fuzzing nightly, TypeScript, `@qntx/tsconfig`, `@qntx/oxlint` and `@qntx/oxfmt`. The reusable workflows' toolchain defaults and uv pins are checked against it by self-tests, and conformance compares caller version files with it. The canonical Rust configuration templates are in [actions/conformance/templates/rust/](actions/conformance/templates/rust/).

## License

Licensed under the MIT License ([LICENSE](LICENSE) or <https://opensource.org/licenses/MIT>).

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in this project shall be licensed as above, without any additional terms or conditions.

---

<div align="center">

A **[QuantX](https://qntx.org)** open-source project.

<a href="https://qntx.org"><img alt="QuantX" width="369" src="https://raw.githubusercontent.com/qntx/.github/main/profile/qntx.svg" /></a>

Code is law. We write both.

</div>
