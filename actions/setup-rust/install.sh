#!/usr/bin/env bash
# Install the planned Rust toolchain. rustup >=1.28 reads rust-toolchain files
# itself; explicit and stable modes install the selected toolchain directly.
set -euo pipefail

die() {
  echo "::error::setup-rust: $*" >&2
  exit 1
}

write_env() {
  if [ -n "${GITHUB_ENV:-}" ]; then
    printf '%s=%s\n' "$1" "$2" >>"$GITHUB_ENV"
  fi
}

if [ -z "${CARGO_HOME:-}" ]; then
  if [ "${RUNNER_OS:-}" = Windows ]; then
    if [ -z "${USERPROFILE:-}" ]; then
      die 'USERPROFILE is required to determine CARGO_HOME'
    fi
    CARGO_HOME="${USERPROFILE}\\.cargo"
  else
    if [ -z "${HOME:-}" ]; then
      die 'HOME is required to determine CARGO_HOME'
    fi
    CARGO_HOME="${HOME}/.cargo"
  fi
fi
export CARGO_HOME
write_env CARGO_HOME "$CARGO_HOME"

if ! command -v rustup >/dev/null 2>&1; then
  cargo_bin="${CARGO_HOME}/bin"
  path_entry="$cargo_bin"
  if [ "${RUNNER_OS:-}" = Windows ]; then
    path_entry="${CARGO_HOME}\\bin"
    if command -v cygpath >/dev/null 2>&1; then
      cargo_bin="$(cygpath -u "$CARGO_HOME")/bin"
    fi
    if [ -z "${RUNNER_TEMP:-}" ]; then
      die 'RUNNER_TEMP is required to install rustup'
    fi
    case "${RUNNER_ARCH:-}" in
      ARM64) rustup_arch='aarch64' ;;
      *) rustup_arch='x86_64' ;;
    esac
    rustup_init="${RUNNER_TEMP}/rustup-init.exe"
    rustup_init_cmd="$rustup_init"
    if command -v cygpath >/dev/null 2>&1; then
      rustup_init_cmd="$(cygpath -u "$rustup_init")"
    fi
    curl --proto '=https' --tlsv1.2 --retry 10 --retry-connrefused --location --silent --show-error --fail \
      "https://win.rustup.rs/${rustup_arch}" --output "$rustup_init"
    "$rustup_init_cmd" --default-toolchain none --no-modify-path -y
  else
    curl --proto '=https' --tlsv1.2 --retry 10 --retry-connrefused --location --silent --show-error --fail \
      https://sh.rustup.rs | sh -s -- --default-toolchain none -y
  fi
  if [ -n "${GITHUB_PATH:-}" ]; then
    printf '%s\n' "$path_entry" >>"$GITHUB_PATH"
  fi
  PATH="${cargo_bin}:$PATH"
  export PATH
  if ! command -v rustup >/dev/null 2>&1; then
    die 'rustup installation did not provide rustup'
  fi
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

install_toolchain() {
  local log attempt status
  log="$(mktemp)"
  for attempt in 1 2 3 4 5; do
    if rustup "$@" 2>&1 | tee "$log"; then
      rm -f "$log"
      return 0
    else
      status=$?
    fi
    if [ "$attempt" -eq 5 ] ||
      ! grep -Fq 'checksum failed for ' "$log" ||
      ! grep -Fq 'this is likely due to an ongoing update of the official release server' "$log"; then
      rm -f "$log"
      return "$status"
    fi
    echo "Retrying rustup toolchain install in 30 seconds (retry $attempt of 4)" >&2
    sleep 30
  done
}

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
  install_toolchain toolchain install --force-non-host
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
  install_cmd+=(--force-non-host)
  export RUSTUP_PERMIT_COPY_RENAME=1
  install_toolchain "${install_cmd[@]}"
  if ! rustup default "$toolchain" --force-non-host; then
    echo "::warning::setup-rust: rustup default ${toolchain} failed"
  fi
  verbose_cmd=(rustc "+${toolchain}" --version --verbose)
fi

verbose_output="$("${verbose_cmd[@]}")"

if [ -n "${GITHUB_ENV:-}" ]; then
  if [ -z "${CARGO_INCREMENTAL+x}" ]; then
    echo 'CARGO_INCREMENTAL=0' >>"$GITHUB_ENV"
  fi
  if [ -z "${CARGO_TERM_COLOR+x}" ]; then
    echo 'CARGO_TERM_COLOR=always' >>"$GITHUB_ENV"
  fi

  marker=''
  if [ -n "${RUNNER_TEMP:-}" ]; then
    marker="${RUNNER_TEMP}/.implicit_cargo_registries_crates_io_protocol"
  fi
  if [ -z "${CARGO_REGISTRIES_CRATES_IO_PROTOCOL+x}" ] || { [ -n "$marker" ] && [ -f "$marker" ]; }; then
    if printf '%s\n' "$verbose_output" | grep -q '^release: 1\.6[89]\.'; then
      if [ -n "$marker" ]; then
        touch "$marker" || true
      fi
      echo 'CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse' >>"$GITHUB_ENV"
    elif printf '%s\n' "$verbose_output" | grep -q '^release: 1\.6[67]\.'; then
      if [ -n "$marker" ]; then
        touch "$marker" || true
      fi
      echo 'CARGO_REGISTRIES_CRATES_IO_PROTOCOL=git' >>"$GITHUB_ENV"
    fi
  fi
  if printf '%s\n' "$verbose_output" | grep -q '^release: 1\.7[01]\.'; then
    echo 'CARGO_HTTP_MULTIPLEXING=false' >>"$GITHUB_ENV"
  fi
fi

printf '%s\n' "$verbose_output"
