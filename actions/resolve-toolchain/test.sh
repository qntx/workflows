#!/usr/bin/env bash
set -euo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
versions="$dir/../conformance/versions.json"
bun_default="$(jq -er '.toolchains.bun' "$versions")"
node_default="$(jq -er '.toolchains.node' "$versions")"
python_default="$(jq -er '.toolchains.python' "$versions")"
fuzz_default="$(jq -er '.toolchains["rust-nightly"]' "$versions")"
fail=0
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT

new_ws() {
  ws="$(mktemp -d "$root/ws.XXXXXX")"
  mkdir -p "$ws/sub/deep"
  rel='sub/deep'
}

run_resolve() {
  local out summary
  out="$(mktemp "$root/out.XXXXXX")"
  summary="$(mktemp "$root/summary.XXXXXX")"
  GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY="$rel" TOOL="$tool" EXPLICIT_VERSION="${explicit-}" \
    GITHUB_OUTPUT="$out" GITHUB_STEP_SUMMARY="$summary" bash "$dir/resolve.sh" >/dev/null
  cat "$out"
}

expect_resolve() {
  local label="$1" wantversion="$2" wantsource="$3" wantpath="$4"
  local got want
  want="$(printf 'version=%s\nsource=%s\npath=%s' "$wantversion" "$wantsource" "$wantpath")"
  if got="$(run_resolve)" && [ "$got" = "$want" ]; then
    echo "ok ${label}"
  else
    echo "FAIL ${label}: got '$(run_resolve 2>/dev/null)' want '${want}'"
    fail=1
  fi
}

expect_fail_msg() {
  local label="$1" needle="$2"
  shift 2
  local err rc
  set +e
  err="$("$@" 2>&1 >/dev/null)"
  rc=$?
  set -e
  if [ "$rc" -eq 0 ]; then
    echo "FAIL ${label} (expected fail)"
    fail=1
    return
  fi
  case "$err" in
    *"$needle"*) echo "ok ${label}" ;;
    *)
      echo "FAIL ${label}: stderr missing '${needle}': ${err}"
      fail=1
      ;;
  esac
}

new_ws
tool=bun
expect_resolve 'bun default' "$bun_default" 'default' ''

new_ws
tool=bun explicit='1.4.4'
printf '%s\n' '1.4.0' >"$ws/sub/.bun-version"
expect_resolve 'explicit bun wins' '1.4.4' 'input' ''
unset explicit

new_ws
tool=bun
printf '%s\n' '1.4.1' >"$ws/sub/.bun-version"
cat >"$ws/package.json" <<'JSON'
{"packageManager":"bun@1.4.4","devEngines":{"packageManager":{"name":"bun","version":"1.4.0"}}}
JSON
expect_resolve '.bun-version beats package files' '1.4.1' '.bun-version' 'sub/.bun-version'

new_ws
tool=bun
cat >"$ws/sub/deep/package.json" <<'JSON'
{"devEngines":{"packageManager":{"name":"bun","version":"1.4.0"}}}
JSON
cat >"$ws/package.json" <<'JSON'
{"packageManager":"bun@1.4.4"}
JSON
expect_resolve 'packageManager beats devEngines across directories' '1.4.4' 'packageManager' 'package.json'

new_ws
tool=bun
cat >"$ws/sub/deep/package.json" <<'JSON'
{"devEngines":{"packageManager":{"name":"bun","version":"1.4.0"}}}
JSON
expect_resolve 'devEngines in nearest package' '1.4.0' 'devEngines.packageManager' 'sub/deep/package.json'

new_ws
tool=bun
cat >"$ws/package.json" <<'JSON'
{"packageManager":"npm@11.6.0","devEngines":{"packageManager":{"name":"bun","version":"1.4.0"}}}
JSON
expect_resolve 'non-bun packageManager falls through to devEngines' '1.4.0' 'devEngines.packageManager' 'package.json'

new_ws
tool=bun
cat >"$ws/package.json" <<'JSON'
{"packageManager":"npm@11.6.0"}
JSON
expect_resolve 'non-bun packageManager alone falls through to default' "$bun_default" 'default' ''

new_ws
tool=node
printf '%s\n' '26.13.0' >"$ws/.node-version"
expect_resolve 'node version file in ancestor' '26.13.0' '.node-version' '.node-version'

new_ws
tool=node
expect_resolve 'node default' "$node_default" 'default' ''

new_ws
tool=python
printf '%s\n' '3.12' >"$ws/sub/.python-version"
expect_resolve 'python version file' '3.12' '.python-version' 'sub/.python-version'

new_ws
tool=python
expect_resolve 'python default' "$python_default" 'default' ''

new_ws
tool=rust-fuzz
printf '%s\n' "$fuzz_default" >"$ws/.github-nightly-placeholder"
mkdir -p "$ws/.github"
mv "$ws/.github-nightly-placeholder" "$ws/.github/nightly-toolchain"
expect_resolve 'fuzz nightly file' "$fuzz_default" '.github/nightly-toolchain' '.github/nightly-toolchain'

new_ws
tool=rust-fuzz
expect_resolve 'fuzz default' "$fuzz_default" 'default' ''

new_ws
tool=bun explicit='1.4.5;rm'
expect_fail_msg 'explicit version charset' 'version charset' \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY=sub/deep TOOL=bun EXPLICIT_VERSION='1.4.5;rm' \
  GITHUB_OUTPUT="$(mktemp "$root/badout.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum.XXXXXX")" bash "$dir/resolve.sh"
unset explicit

new_ws
tool=bun
printf '%s\n' '{broken' >"$ws/package.json"
expect_fail_msg 'invalid package json' 'invalid package.json' \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY=sub/deep TOOL=bun EXPLICIT_VERSION='' \
  GITHUB_OUTPUT="$(mktemp "$root/badout2.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum2.XXXXXX")" bash "$dir/resolve.sh"

expect_fail_msg 'absolute working directory' 'relative' \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY=/etc TOOL=bun EXPLICIT_VERSION='' \
  GITHUB_OUTPUT="$(mktemp "$root/badout3.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum3.XXXXXX")" bash "$dir/resolve.sh"
expect_fail_msg 'dotdot working directory' "contains '..'" \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY=sub/../.. TOOL=bun EXPLICIT_VERSION='' \
  GITHUB_OUTPUT="$(mktemp "$root/badout4.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum4.XXXXXX")" bash "$dir/resolve.sh"
expect_fail_msg 'missing working directory' 'does not exist' \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY=missing TOOL=bun EXPLICIT_VERSION='' \
  GITHUB_OUTPUT="$(mktemp "$root/badout5.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum5.XXXXXX")" bash "$dir/resolve.sh"
expect_fail_msg 'bad working directory charset' 'charset' \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY='sub;rm' TOOL=bun EXPLICIT_VERSION='' \
  GITHUB_OUTPUT="$(mktemp "$root/badout6.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum6.XXXXXX")" bash "$dir/resolve.sh"

new_ws
evil="$ws/evil
version=1.0.0;x"
mkdir -p "$evil"
printf '%s\n' '1.4.4' >"$evil/.bun-version"
ln -s "$evil" "$ws/pkg"
expect_fail_msg 'symlinked working directory resolves to disallowed path' 'disallowed path' \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY=pkg TOOL=bun EXPLICIT_VERSION='' \
  GITHUB_OUTPUT="$(mktemp "$root/badout7.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum7.XXXXXX")" bash "$dir/resolve.sh"

new_ws
mkdir -p "$ws/target"
printf '%s\n' '1.4.4' >"$ws/target/version"
ln -s ../target/version "$ws/sub/.bun-version"
expect_fail_msg 'symlinked version file' 'must not be a symlink' \
  env GITHUB_WORKSPACE="$ws" WORKING_DIRECTORY=sub/deep TOOL=bun EXPLICIT_VERSION='' \
  GITHUB_OUTPUT="$(mktemp "$root/badout8.XXXXXX")" GITHUB_STEP_SUMMARY="$(mktemp "$root/badsum8.XXXXXX")" bash "$dir/resolve.sh"

script="$dir/resolve.sh"
if grep -F "bun) DEFAULT_VERSION='${bun_default}'" "$script" >/dev/null &&
  grep -F "node) DEFAULT_VERSION='${node_default}'" "$script" >/dev/null &&
  grep -F "python) DEFAULT_VERSION='${python_default}'" "$script" >/dev/null &&
  grep -F "rust-fuzz) DEFAULT_VERSION='${fuzz_default}'" "$script" >/dev/null; then
  echo 'ok exact defaults match actions/conformance/versions.json'
else
  echo 'FAIL exact defaults differ from actions/conformance/versions.json'
  fail=1
fi

repo_root="$(cd "$dir/../.." && pwd)"
default_count=0
defaults_documented=1
while IFS= read -r value; do
  default_count=$((default_count + 1))
  if grep -F "$value" "$repo_root/docs/CONSUMERS.md" >/dev/null &&
    grep -F "$value" "$repo_root/docs/MIGRATION.md" >/dev/null; then
    echo "ok default documented: $value"
  else
    echo "FAIL default missing from consumer or migration docs: $value"
    defaults_documented=0
  fi
done < <(sed -n "s/^  [a-z-]*) DEFAULT_VERSION='\([^']*\)' ;;$/\1/p" "$script")
if [ "$default_count" -ne 4 ] || [ "$defaults_documented" -ne 1 ]; then
  echo 'FAIL default documentation drift check'
  fail=1
fi

action="$dir/action.yml"
if grep -F 'tool:' "$action" >/dev/null &&
  grep -F 'explicit-version:' "$action" >/dev/null &&
  grep -F 'working-directory:' "$action" >/dev/null &&
  grep -F 'steps.resolve.outputs.version' "$action" >/dev/null &&
  grep -F 'steps.resolve.outputs.source' "$action" >/dev/null &&
  grep -F 'steps.resolve.outputs.path' "$action" >/dev/null; then
  echo 'ok action wiring'
else
  echo 'FAIL action wiring'
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  echo 'resolve-toolchain tests failed'
  exit 1
fi
echo 'resolve-toolchain tests passed'
