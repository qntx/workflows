#!/usr/bin/env bash
set -euo pipefail

fail() {
  echo "::error::resolve-toolchain: $*" >&2
  exit 1
}

TOOL="${TOOL:?TOOL is required}"
EXPLICIT="${EXPLICIT_VERSION-}"
REL="${WORKING_DIRECTORY:-.}"
[ -n "$REL" ] || REL='.'

case "$TOOL" in
  bun) VERSION_KEY='bun' ;;
  node) VERSION_KEY='node' ;;
  python) VERSION_KEY='python' ;;
  rust-fuzz) VERSION_KEY='rust-nightly' ;;
  *) fail "unknown tool: ${TOOL}" ;;
esac

VERSIONS_JSON="$GITHUB_ACTION_PATH/../conformance/versions.json"
if ! DEFAULT_VERSION="$(jq -er --arg key "$VERSION_KEY" '.toolchains[$key] // empty' "$VERSIONS_JSON" 2>/dev/null)" ||
  [ -z "$DEFAULT_VERSION" ]; then
  fail "missing ${VERSION_KEY} default in versions.json"
fi

workspace="${GITHUB_WORKSPACE:-$PWD}"
root="$(realpath "$workspace")"

rel_path() {
  local abs="$1"
  if [ "$abs" = "$root" ]; then
    printf '.'
  else
    printf '%s' "${abs#"$root"/}"
  fi
}

if [[ "$REL" = /* ]]; then
  fail "working-directory must be relative: ${REL}"
fi
if ! [[ "$REL" =~ ^[A-Za-z0-9._/-]+$ ]]; then
  fail "working-directory charset: ${REL}"
fi
if [[ "$REL" =~ (^|/)\.\.(/|$) ]]; then
  fail "working-directory contains '..': ${REL}"
fi
if ! start="$(realpath "$root/$REL" 2>/dev/null)" || [ ! -d "$start" ]; then
  fail "working-directory does not exist: ${REL}"
fi
if ! [[ "$(rel_path "$start")" =~ ^[A-Za-z0-9._/-]+$ ]]; then
  fail "working-directory resolves to a disallowed path: ${REL}"
fi
if [ "$start" != "$root" ] && [ "${start#"$root"/}" = "$start" ]; then
  fail "working-directory escapes workspace: ${REL}"
fi

read_version_file() {
  awk 'NF { print $1; exit }' "$1"
}

FOUND_FILE=''
find_file_up() {
  local name="$1" d="$start"
  FOUND_FILE=''
  while true; do
    [ -L "$d/$name" ] && fail "version file must not be a symlink: $(rel_path "$d")/$name"
    if [ -f "$d/$name" ]; then
      FOUND_FILE="$d/$name"
      return 0
    fi
    [ "$d" = "$root" ] && return 1
    d="$(dirname "$d")"
  done
}

FOUND_PATH=''
FOUND_VERSION=''
find_bun_package() {
  local kind="$1" d="$start" file value
  FOUND_PATH=''
  FOUND_VERSION=''
  while true; do
    file="$d/package.json"
    [ -L "$file" ] && fail "version file must not be a symlink: $(rel_path "$d")/package.json"
    if [ -f "$file" ]; then
      case "$kind" in
        packageManager)
          if ! value="$(jq -r '.packageManager // empty' "$file" 2>/dev/null)"; then
            fail "invalid package.json: $(rel_path "$d")/package.json"
          fi
          if [[ "$value" == bun@* ]]; then
            value="${value#bun@}"
            if [ -n "$value" ]; then
              FOUND_PATH="$file"
              FOUND_VERSION="$value"
              return 0
            fi
          fi
          ;;
        devEngines)
          if ! value="$(jq -r '(.devEngines.packageManager // {}) as $pm | if (($pm | type) == "object" and ($pm.name // "") == "bun") then ($pm.version // "") else "" end' "$file" 2>/dev/null)"; then
            fail "invalid package.json: $(rel_path "$d")/package.json"
          fi
          if [ -n "$value" ]; then
            FOUND_PATH="$file"
            FOUND_VERSION="$value"
            return 0
          fi
          ;;
        *) fail "internal error: unknown bun package field ${kind}" ;;
      esac
    fi
    [ "$d" = "$root" ] && return 1
    d="$(dirname "$d")"
  done
}

version=''
source=''
path=''

if [ -n "$EXPLICIT" ]; then
  version="$EXPLICIT"
  source='input'
else
  case "$TOOL" in
    bun)
      if find_file_up '.bun-version'; then
        file="$FOUND_FILE"
        version="$(read_version_file "$file")"
        source='.bun-version'
        path="$(rel_path "$file")"
      elif find_bun_package packageManager; then
        version="$FOUND_VERSION"
        source='packageManager'
        path="$(rel_path "$FOUND_PATH")"
      elif find_bun_package devEngines; then
        version="$FOUND_VERSION"
        source='devEngines.packageManager'
        path="$(rel_path "$FOUND_PATH")"
      fi
      ;;
    node)
      if find_file_up '.node-version'; then
        file="$FOUND_FILE"
        version="$(read_version_file "$file")"
        source='.node-version'
        path="$(rel_path "$file")"
      fi
      ;;
    python)
      if find_file_up '.python-version'; then
        file="$FOUND_FILE"
        version="$(read_version_file "$file")"
        source='.python-version'
        path="$(rel_path "$file")"
      fi
      ;;
    rust-fuzz)
      file="$root/.github/nightly-toolchain"
      [ -L "$file" ] && fail 'version file must not be a symlink: .github/nightly-toolchain'
      if [ -f "$file" ]; then
        version="$(read_version_file "$file")"
        source='.github/nightly-toolchain'
        path='.github/nightly-toolchain'
      fi
      ;;
  esac
fi

if [ -z "$version" ]; then
  version="$DEFAULT_VERSION"
  source='default'
  path=''
fi

if ! [[ "$version" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*$ ]]; then
  fail "${TOOL} version charset: ${version}"
fi
if ! [[ "$path" =~ ^[A-Za-z0-9._/-]*$ ]]; then
  fail 'resolved version-file path contains disallowed characters'
fi

{
  printf 'version=%s\n' "$version"
  printf 'source=%s\n' "$source"
  printf 'path=%s\n' "$path"
} >>"$GITHUB_OUTPUT"

if [ -n "$path" ]; then
  printf 'resolve-toolchain: %s %s from %s (%s)\n' "$TOOL" "$version" "$source" "$path"
else
  printf 'resolve-toolchain: %s %s from %s\n' "$TOOL" "$version" "$source"
fi

{
  echo '### Toolchain resolution'
  echo
  echo "- tool: \`${TOOL}\`"
  echo "- version: \`${version}\`"
  echo "- source: \`${source}\`"
  if [ -n "$path" ]; then
    echo "- path: \`${path}\`"
  fi
} >>"$GITHUB_STEP_SUMMARY"
