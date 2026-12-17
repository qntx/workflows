# Pinning and Dependabot

Pin every callee to the full commit hash of a published release and keep the release version in a same-line comment. The annotated moving major tag `v<major>` (now `v3`) moves only to published release commits for that major, but callers should not use it: a moving tag changes release-permissioned workflow code without a reviewed change in the caller. Releases are cut by pushing an annotated `vX.Y.Z` tag on a `main` commit. `v2.0.0` is a historical immutable tag, not the consumer pin.

```yaml
jobs:
  ci:
    uses: qntx/workflows/.github/workflows/ci-bun.yml@17df48621f924b8405a6b105e1cbe335563f37b6 # v3.1.0
    permissions:
      contents: read
```

Keep pins current with the `github-actions` Dependabot ecosystem. Group minor and patch updates behind a seven-day cooldown; major updates remain individual reviews.

```yaml
version: 2
updates:
  - package-ecosystem: 'github-actions'
    directory: '/'
    schedule:
      interval: 'weekly'
    cooldown:
      default-days: 7
    groups:
      actions-minor-patch:
        patterns: ['*']
        update-types: ['minor', 'patch']
```
