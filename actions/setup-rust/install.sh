#!/usr/bin/env bash
# Install the planned Rust toolchain. rustup >=1.28 reads rust-toolchain files
# itself; explicit and stable modes install the selected toolchain directly.
set -euo pipefail

die() {
  echo "::error::setup-rust: $*" >&2
  exit 1
}

if ! command -v rustup >/dev/null 2>&1; then
  die 'rustup is required to install a Rust toolchain'
fi

dir="${WORK_DIR:-}"
if [ -z "$dir" ] || [ ! -d "$dir" ]; then
  die 'working directory not found'
fi

case "${COMPONENTS:-}" in
  *[!A-Za-z0-9_,.+\ -]*) die 'components charset' ;;
esac
case "${TARGETS:-}" in
  *[!A-Za-z0-9_,.+\ -]*) die 'targets charset' ;;
esac

components_list=()
if [ -n "${COMPONENTS:-}" ]; then
  component_words="${COMPONENTS//,/ }"
  set -f
  # shellcheck disable=SC2206
  components_list=($component_words)
  set +f
fi
targets_list=()
if [ -n "${TARGETS:-}" ]; then
  target_words="${TARGETS//,/ }"
  set -f
  # shellcheck disable=SC2206
  targets_list=($target_words)
  set +f
fi

mode="${MODE:-}"
case "$mode" in
  explicit)
    toolchain="${TOOLCHAIN:-}"
    case "$toolchain" in
      '' | *[!A-Za-z0-9._+-]*) die 'explicit toolchain charset' ;;
    esac
    ;;
  file | stable) ;;
  *) die "unknown install mode: ${mode}" ;;
esac

if [ "$mode" = file ]; then
  rustup_ver="$(rustup --version | awk 'NR == 1 {print $2}')"
  case "$rustup_ver" in
    '' | *[!0-9.]*) die "unexpected rustup version '${rustup_ver}'" ;;
  esac
  major="${rustup_ver%%.*}"
  minor="${rustup_ver#*.}"
  minor="${minor%%.*}"
  if [ "$major" -lt 1 ] || { [ "$major" -eq 1 ] && [ "$minor" -lt 28 ]; }; then
    die "rustup ${rustup_ver} cannot install from a toolchain file; needs >= 1.28"
  fi

  cd "$dir"
  rustup toolchain install
  if [ "${#components_list[@]}" -gt 0 ]; then
    rustup component add "${components_list[@]}"
  fi
  if [ "${#targets_list[@]}" -gt 0 ]; then
    rustup target add "${targets_list[@]}"
  fi
  verbose_cmd=(rustc --version --verbose)
else
  if [ "$mode" = stable ]; then
    toolchain='stable'
  fi
  install_cmd=(toolchain install "$toolchain" --profile minimal --no-self-update)
  if [ "${#components_list[@]}" -gt 0 ]; then
    for component in "${components_list[@]}"; do
      install_cmd+=(--component "$component")
    done
  fi
  if [ "${#targets_list[@]}" -gt 0 ]; then
    for target in "${targets_list[@]}"; do
      install_cmd+=(--target "$target")
    done
  fi
  if [ "$toolchain" = nightly ] && [ -n "${COMPONENTS:-}" ]; then
    install_cmd+=(--allow-downgrade)
  fi
  export RUSTUP_PERMIT_COPY_RENAME=1
  rustup "${install_cmd[@]}"
  if ! rustup default "$toolchain"; then
    echo "::warning::setup-rust: rustup default ${toolchain} failed"
  fi
  verbose_cmd=(rustc "+${toolchain}" --version --verbose)
fi

if [ -n "${GITHUB_ENV:-}" ]; then
  if [ -z "${CARGO_INCREMENTAL+x}" ]; then
    echo 'CARGO_INCREMENTAL=0' >>"$GITHUB_ENV"
  fi
  if [ -z "${CARGO_TERM_COLOR+x}" ]; then
    echo 'CARGO_TERM_COLOR=always' >>"$GITHUB_ENV"
  fi
fi

"${verbose_cmd[@]}"
