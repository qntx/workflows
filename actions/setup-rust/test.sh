#!/usr/bin/env bash
# shellcheck disable=SC2016
set -euo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
fail=0
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
runner_temp="$(mktemp -d "$root/runner-temp.XXXXXX")"
test_home="$(mktemp -d "$root/home.XXXXXX")"

expect_out() {
  local label="$1" want="$2"
  shift 2
  local got
  if got="$("$@")"; then
    if [ "$got" = "$want" ]; then
      echo "ok ${label}"
    else
      echo "FAIL ${label}: got '${got}' want '${want}'"
      fail=1
    fi
  else
    echo "FAIL ${label} (expected ok)"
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

new_ws() {
  wd="$(mktemp -d "$root/wd.XXXXXX")"
}

make_rustup_stub() {
  local version="${1:-1.28.2}"
  stub_bin="$(mktemp -d "$root/stub.XXXXXX")"
  rustup_log="$(mktemp "$root/rustup-log.XXXXXX")"
  rustup_pwd_log="$(mktemp "$root/rustup-pwd.XXXXXX")"
  rustup_count="$(mktemp "$root/rustup-count.XXXXXX")"
  rustc_log="$(mktemp "$root/rustc-log.XXXXXX")"
  cat >"$stub_bin/rustup" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$rustup_log"
printf '%s\n' "\$PWD" >>"$rustup_pwd_log"
if [ "\${1:-}" = "--version" ]; then
  printf 'rustup $version (stub)\n'
fi
if [ "\${RUSTUP_STUB_FAIL_DEFAULT:-0}" = "1" ] && [ "\${1:-}" = "default" ]; then
  exit 42
fi
if [ "\${RUSTUP_STUB_CHECKSUM_FAILS:-0}" -gt 0 ] && [ "\${1:-}" = "toolchain" ] && [ "\${2:-}" = "install" ]; then
  count=0
  if [ -s "$rustup_count" ]; then
    count="\$(cat "$rustup_count")"
  fi
  count=\$((count + 1))
  printf '%s\n' "\$count" >"$rustup_count"
  if [ "\$count" -le "\${RUSTUP_STUB_CHECKSUM_FAILS:-0}" ]; then
    printf '%s\n' "error: checksum failed for 'stub'" >&2
    printf '%s\n' 'error: this is likely due to an ongoing update of the official release server' >&2
    exit 1
  fi
fi
exit 0
EOF
  chmod +x "$stub_bin/rustup"
  cat >"$stub_bin/rustc" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$rustc_log"
release="\${RUSTC_STUB_RELEASE:-1.94.0}"
case " \$* " in
  *' --verbose '*)
    printf 'rustc %s (stub)\nbinary: rustc\nrelease: %s\n' "\$release" "\$release"
    ;;
  *)
    printf 'rustc %s (stub)\n' "\$release"
    ;;
esac
EOF
  chmod +x "$stub_bin/rustc"
  cat >"$stub_bin/sleep" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
  chmod +x "$stub_bin/sleep"
  stub_path="$stub_bin:$PATH"
}

install_input() {
  IMODE="$1"
  ITOOLCHAIN="${2-}"
  ICOMPONENTS="${3-}"
  ITARGETS="${4-}"
  IFAIL_DEFAULT=0
  ICHECKSUM_FAILS=0
  IRUSTC_RELEASE='1.94.0'
  IRUNNER_OS='Linux'
  IRUNNER_ARCH='X64'
  IRUNNER_TEMP="$runner_temp"
  ICARGO_HOME_SET=0
  ICARGO_HOME_VALUE=''
  IPATH_OVERRIDE=''
  IGITHUB_PATH=''
}

run_install() {
  env_cmd=(env -u CARGO_HOME -u CARGO_REGISTRIES_CRATES_IO_PROTOCOL -u CARGO_HTTP_MULTIPLEXING)
  if [ "${ICARGO_HOME_SET:-0}" = 1 ]; then
    env_cmd+=("CARGO_HOME=$ICARGO_HOME_VALUE")
  fi
  path_value="$stub_path"
  if [ -n "${IPATH_OVERRIDE:-}" ]; then
    path_value="$IPATH_OVERRIDE"
  fi
  "${env_cmd[@]}" \
    PATH="$path_value" \
    MODE="${IMODE:-stable}" \
    TOOLCHAIN="${ITOOLCHAIN-}" \
    WORK_DIR="$wd" \
    COMPONENTS="${ICOMPONENTS-}" \
    TARGETS="${ITARGETS-}" \
    HOME="$test_home" \
    USERPROFILE="$test_home" \
    RUNNER_OS="$IRUNNER_OS" \
    RUNNER_ARCH="$IRUNNER_ARCH" \
    RUNNER_TEMP="$IRUNNER_TEMP" \
    GITHUB_ENV="${IENVFILE-}" \
    GITHUB_PATH="$IGITHUB_PATH" \
    RUSTUP_STUB_FAIL_DEFAULT="${IFAIL_DEFAULT:-0}" \
    RUSTUP_STUB_CHECKSUM_FAILS="$ICHECKSUM_FAILS" \
    RUSTC_STUB_RELEASE="$IRUSTC_RELEASE" \
    bash "$dir/install.sh"
}

make_bootstrap_stub() {
  boot_bin="$(mktemp -d "$root/boot.XXXXXX")"
  curl_log="$(mktemp "$root/curl-log.XXXXXX")"
  rustup_init_log="$(mktemp "$root/rustup-init-log.XXXXXX")"
  cat >"$boot_bin/rustup-init" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$rustup_init_log"
mkdir -p "\$CARGO_HOME/bin"
cp "$stub_bin/rustup" "\$CARGO_HOME/bin/rustup"
cp "$stub_bin/rustc" "\$CARGO_HOME/bin/rustc"
EOF
  chmod +x "$boot_bin/rustup-init"
  cat >"$boot_bin/curl" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$curl_log"
out=''
while [ "\$#" -gt 0 ]; do
  if [ "\$1" = --output ]; then
    out="\$2"
    shift 2
  else
    shift
  fi
done
if [ -n "\$out" ]; then
  cp "$boot_bin/rustup-init" "\$out"
  chmod +x "\$out"
else
  bash "$boot_bin/rustup-init" --default-toolchain none -y
  printf '%s\n' '# bootstrap already ran'
fi
EOF
  chmod +x "$boot_bin/curl"
}

expect_log() {
  local label="$1" want="$2" file="$3" got
  got="$(cat "$file")"
  if [ "$got" = "$want" ]; then
    echo "ok ${label}"
  else
    echo "FAIL ${label}: got '${got}' want '${want}'"
    fail=1
  fi
}

plan() {
  env -u GITHUB_OUTPUT WORK_DIR="$wd" GITHUB_WORKSPACE="${GW:-$wd}" RUST_VERSION="${RUST_VERSION-}" bash "$dir/plan.sh"
}

plan_rv() {
  RUST_VERSION="$1" plan
}

new_ws
expect_out 'explicit wins without file' 'explicit' plan_rv stable

new_ws
printf '%s\n' '[toolchain]' 'channel = "1.94"' >"$wd/rust-toolchain.toml"
expect_out 'explicit wins over toml' 'explicit' plan_rv beta

new_ws
printf '%s\n' '[toolchain]' 'channel = "1.94"' >"$wd/rust-toolchain.toml"
expect_out 'toml gives file' 'file' plan

new_ws
printf '%s\n' '1.94' >"$wd/rust-toolchain"
expect_out 'plain file gives file' 'file' plan

new_ws
mkdir "$wd/rust-toolchain.toml"
expect_out 'toml directory is not the file' 'stable' plan

new_ws
expect_out 'no file gives stable' 'stable' plan

new_ws
printf '%s\n' 'channel = "beta"' >"$wd/rust-toolchain.toml"
out="$(mktemp "$root/out.XXXXXX")"
WORK_DIR="$wd" RUST_VERSION='' GITHUB_OUTPUT="$out" bash "$dir/plan.sh" >/dev/null
if [ "$(cat "$out")" = 'mode=file' ]; then
  echo 'ok github output mode'
else
  echo "FAIL github output mode: $(cat "$out")"
  fail=1
fi

new_ws
expect_fail_msg 'rust-version charset' 'charset' plan_rv '1.94;rm'

new_ws
expect_fail_msg 'missing work dir' 'not found' env -u GITHUB_OUTPUT WORK_DIR="$root/no-such-dir" RUST_VERSION='' bash "$dir/plan.sh"

# rustup walks up from the working directory; the walk must stop at
# GITHUB_WORKSPACE (inclusive) like the caller jail does.
ws_anc="$(mktemp -d "$root/ancws.XXXXXX")"
mkdir -p "$ws_anc/sub/deep"
printf '%s\n' '[toolchain]' 'channel = "1.94"' >"$ws_anc/rust-toolchain.toml"
wd="$ws_anc/sub/deep"
expect_out 'ancestor file inside workspace' 'file' env -u GITHUB_OUTPUT WORK_DIR="$wd" GITHUB_WORKSPACE="$ws_anc" RUST_VERSION='' bash "$dir/plan.sh"

ws_above="$(mktemp -d "$root/abovews.XXXXXX")"
mkdir -p "$ws_above/sub"
printf '%s\n' '[toolchain]' 'channel = "1.94"' >"$root/rust-toolchain.toml"
wd="$ws_above/sub"
expect_out 'file above workspace ignored' 'stable' env -u GITHUB_OUTPUT WORK_DIR="$wd" GITHUB_WORKSPACE="$ws_above" RUST_VERSION='' bash "$dir/plan.sh"
rm -f "$root/rust-toolchain.toml"
new_ws

# install.sh uses a stub rustup so the exact argv is hermetic and visible.
make_rustup_stub
envfile="$(mktemp "$root/env.XXXXXX")"
install_input explicit 1.94 'rustfmt, clippy' 'wasm32-unknown-unknown'
IENVFILE="$envfile"
if run_install >/dev/null; then
  expect_log 'explicit install argv' $'toolchain install 1.94 --profile minimal --no-self-update --component rustfmt --component clippy --target wasm32-unknown-unknown --force-non-host
default 1.94 --force-non-host' "$rustup_log"
else
  echo 'FAIL explicit install (expected ok)'
  fail=1
fi

make_rustup_stub
install_input stable
IENVFILE="$envfile"
if run_install >/dev/null; then
  expect_log 'stable install argv' $'toolchain install stable --profile minimal --no-self-update --force-non-host
default stable --force-non-host' "$rustup_log"
else
  echo 'FAIL stable install (expected ok)'
  fail=1
fi

make_rustup_stub
install_input explicit nightly rustfmt
IENVFILE="$envfile"
if run_install >/dev/null; then
  expect_log 'nightly component allows downgrade' $'toolchain install nightly --profile minimal --no-self-update --component rustfmt --allow-downgrade --force-non-host
default nightly --force-non-host' "$rustup_log"
else
  echo 'FAIL nightly install (expected ok)'
  fail=1
fi

make_rustup_stub
install_input file '' 'rustfmt, clippy' 'wasm32-unknown-unknown'
IENVFILE="$envfile"
if run_install >/dev/null; then
  expect_log 'file install argv' $'--version
toolchain install --force-non-host
component add rustfmt clippy
target add wasm32-unknown-unknown' "$rustup_log"
  install_cwd="$(sed -n '2p' "$rustup_pwd_log")"
  if [ "$(realpath "$install_cwd")" = "$(realpath "$wd")" ]; then
    echo 'ok file install runs in work dir'
  else
    echo "FAIL file install cwd: got '${install_cwd}' want '${wd}'"
    fail=1
  fi
else
  echo 'FAIL file install (expected ok)'
  fail=1
fi

make_rustup_stub 1.27.1
install_input file
IENVFILE="$envfile"
expect_fail_msg 'file rustup 1.27 fails' 'needs >= 1.28' run_install

make_rustup_stub
install_input bogus
IENVFILE="$envfile"
expect_fail_msg 'bad mode fails' 'unknown install mode' run_install

make_rustup_stub
install_input explicit '1.94;rm'
IENVFILE="$envfile"
expect_fail_msg 'explicit charset failure' 'explicit toolchain charset' run_install

# install.sh charset gates reject metacharacters before rustup runs.
make_rustup_stub
install_input stable '' 'rustfmt;rm'
expect_fail_msg 'components charset ;' 'components charset' run_install
install_input stable '' 'rustfmt@x'
expect_fail_msg 'components charset @' 'components charset' run_install
install_input stable '' 'rust[fmt'
expect_fail_msg 'components charset [' 'components charset' run_install
install_input stable '' '' 'wasm32;rm'
expect_fail_msg 'targets charset ;' 'targets charset' run_install
install_input stable '' '' 'wasm32@x'
expect_fail_msg 'targets charset @' 'targets charset' run_install
install_input stable '' '' 'wasm32[x'
expect_fail_msg 'targets charset [' 'targets charset' run_install

make_rustup_stub
make_bootstrap_stub
install_input stable
IPATH_OVERRIDE="$boot_bin:/usr/bin:/bin"
IENVFILE="$(mktemp "$root/envboot.XXXXXX")"
IGITHUB_PATH="$(mktemp "$root/pathboot.XXXXXX")"
if run_install >/dev/null &&
  grep -Fq 'https://sh.rustup.rs' "$curl_log" &&
  [ "$(cat "$IGITHUB_PATH")" = "$test_home/.cargo/bin" ] &&
  grep -q '^toolchain install stable ' "$rustup_log"; then
  echo 'ok unix rustup bootstrap'
else
  echo 'FAIL unix rustup bootstrap'
  fail=1
fi

make_rustup_stub
make_bootstrap_stub
install_input stable
IRUNNER_OS='Windows'
IRUNNER_ARCH='ARM64'
ICARGO_HOME_SET=1
ICARGO_HOME_VALUE="$root/win-cargo"
IPATH_OVERRIDE="$boot_bin:/usr/bin:/bin"
IENVFILE="$(mktemp "$root/envbootwin.XXXXXX")"
IGITHUB_PATH="$(mktemp "$root/pathbootwin.XXXXXX")"
if run_install >/dev/null &&
  grep -Fq 'https://win.rustup.rs/aarch64' "$curl_log" &&
  [ "$(cat "$rustup_init_log")" = '--default-toolchain none --no-modify-path -y' ] &&
  [ "$(cat "$IGITHUB_PATH")" = "${ICARGO_HOME_VALUE}\\bin" ] &&
  grep -q '^toolchain install stable ' "$rustup_log"; then
  echo 'ok windows rustup bootstrap'
else
  echo 'FAIL windows rustup bootstrap'
  fail=1
fi

make_rustup_stub
install_input stable
envfile_unset="$(mktemp "$root/envunset.XXXXXX")"
IENVFILE="$envfile_unset"
want_env="CARGO_HOME=${test_home}/.cargo"$'\n'"CARGO_INCREMENTAL=0"$'\n'"CARGO_TERM_COLOR=always"
if run_install >/dev/null && [ "$(cat "$envfile_unset")" = "$want_env" ]; then
  echo 'ok cargo env defaults written when unset'
else
  echo "FAIL cargo env defaults: $(cat "$envfile_unset")"
  fail=1
fi

install_input stable
envfile_set="$(mktemp "$root/envset.XXXXXX")"
IENVFILE="$envfile_set"
export CARGO_INCREMENTAL=1 CARGO_TERM_COLOR=never
if run_install >/dev/null; then
  env_rc=0
else
  env_rc=1
fi
unset CARGO_INCREMENTAL CARGO_TERM_COLOR
if [ "$env_rc" -eq 0 ] && [ "$(cat "$envfile_set")" = "CARGO_HOME=${test_home}/.cargo" ]; then
  echo 'ok cargo env defaults not overwritten'
else
  echo "FAIL cargo env overwrite: $(cat "$envfile_set")"
  fail=1
fi

make_rustup_stub
install_input stable
ICARGO_HOME_SET=1
ICARGO_HOME_VALUE="$root/custom-cargo"
IENVFILE="$(mktemp "$root/envcargo.XXXXXX")"
if run_install >/dev/null && [ "$(sed -n '1p' "$IENVFILE")" = "CARGO_HOME=$ICARGO_HOME_VALUE" ]; then
  echo 'ok existing cargo home exported'
else
  echo 'FAIL existing cargo home exported'
  fail=1
fi

make_rustup_stub
install_input stable
ICHECKSUM_FAILS=2
IENVFILE="$(mktemp "$root/envretry.XXXXXX")"
if retry_out="$(run_install 2>&1)"; then
  install_count="$(grep -c '^toolchain install stable ' "$rustup_log" || true)"
  retry_count="$(printf '%s\n' "$retry_out" | grep -c 'Retrying rustup toolchain install' || true)"
  if [ "$install_count" -eq 3 ] && [ "$retry_count" -eq 2 ]; then
    echo 'ok checksum race retries install'
  else
    echo "FAIL checksum retry counts: installs=$install_count retries=$retry_count"
    fail=1
  fi
else
  echo "FAIL checksum retry install: $retry_out"
  fail=1
fi

make_rustup_stub
install_input explicit 1.68.0 rustfmt
IRUSTC_RELEASE='1.68.0'
IRUNNER_TEMP="$(mktemp -d "$root/rt68.XXXXXX")"
IENVFILE="$(mktemp "$root/env68.XXXXXX")"
if run_install >/dev/null &&
  grep -q '^CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse$' "$IENVFILE" &&
  [ -f "$IRUNNER_TEMP/.implicit_cargo_registries_crates_io_protocol" ]; then
  echo 'ok rust 1.68 uses sparse registry'
else
  echo 'FAIL rust 1.68 sparse registry'
  fail=1
fi

make_rustup_stub
install_input explicit 1.66.0 rustfmt
IRUSTC_RELEASE='1.66.0'
IRUNNER_TEMP="$(mktemp -d "$root/rt66.XXXXXX")"
IENVFILE="$(mktemp "$root/env66.XXXXXX")"
if run_install >/dev/null &&
  grep -q '^CARGO_REGISTRIES_CRATES_IO_PROTOCOL=git$' "$IENVFILE" &&
  [ -f "$IRUNNER_TEMP/.implicit_cargo_registries_crates_io_protocol" ]; then
  echo 'ok rust 1.66 uses git registry'
else
  echo 'FAIL rust 1.66 git registry'
  fail=1
fi

make_rustup_stub
install_input explicit 1.70.0 rustfmt
IRUSTC_RELEASE='1.70.0'
IRUNNER_TEMP="$(mktemp -d "$root/rt70.XXXXXX")"
IENVFILE="$(mktemp "$root/env70.XXXXXX")"
if run_install >/dev/null &&
  grep -q '^CARGO_HTTP_MULTIPLEXING=false$' "$IENVFILE"; then
  echo 'ok rust 1.70 disables curl multiplexing'
else
  echo 'FAIL rust 1.70 curl multiplexing'
  fail=1
fi

make_rustup_stub
install_input file
IRUSTC_RELEASE='1.71.1'
IRUNNER_TEMP="$(mktemp -d "$root/rt71.XXXXXX")"
IENVFILE="$(mktemp "$root/env71.XXXXXX")"
if run_install >/dev/null &&
  grep -q '^CARGO_HTTP_MULTIPLEXING=false$' "$IENVFILE"; then
  echo 'ok file-mode rust 1.71 disables curl multiplexing'
else
  echo 'FAIL file-mode rust 1.71 curl multiplexing'
  fail=1
fi

make_rustup_stub
install_input stable
IFAIL_DEFAULT=1
IENVFILE="$envfile"
set +e
default_out="$(run_install 2>&1)"
default_rc=$?
set -e
if [ "$default_rc" -eq 0 ]; then
  case "$default_out" in
    *'::warning::setup-rust: rustup default stable failed'*) echo 'ok rustup default failure only warns' ;;
    *)
      echo "FAIL rustup default warning missing: ${default_out}"
      fail=1
      ;;
  esac
else
  echo "FAIL rustup default failure exited ${default_rc}: ${default_out}"
  fail=1
fi

# Jail: reuse the setup-wasm contract at a smaller surface.
ws_root="$(mktemp -d "$root/wsroot.XXXXXX")"
mkdir -p "$ws_root/packages/foo" "$ws_root/outside-parent"
outside="$(mktemp -d "$root/outside.XXXXXX")"
ln -s "$outside" "$ws_root/outlink"

jail() {
  GITHUB_WORKSPACE="$ws_root" REL="$1" bash "$dir/jail.sh"
}

expect_out 'jail dot' "$(realpath "$ws_root")" jail '.'
expect_out 'jail subdir' "$(realpath "$ws_root/packages/foo")" jail 'packages/foo'
expect_fail_msg 'dotdot stays inside' 'empty or ..' jail 'packages/../outside-parent'
expect_fail_msg 'leading dotdot' 'start with .' jail '../b'
expect_fail_msg 'absolute' 'relative' jail '/etc'
expect_fail_msg 'charset' 'charset' jail 'foo;rm'
expect_fail_msg 'missing dir' 'does not exist' jail 'missing-dir'
expect_fail_msg 'symlink escape' 'escapes workspace' jail 'outlink'

out="$(mktemp "$root/out.XXXXXX")"
GITHUB_WORKSPACE="$ws_root" REL='packages/foo' GITHUB_OUTPUT="$out" bash "$dir/jail.sh" >/dev/null
if grep -q '^rel=packages/foo$' "$out" && grep -q "^path=$(realpath "$ws_root/packages/foo")$" "$out"; then
  echo 'ok jail outputs path and rel'
else
  echo "FAIL jail outputs: $(cat "$out")"
  fail=1
fi
out="$(mktemp "$root/out.XXXXXX")"
GITHUB_WORKSPACE="$ws_root" REL='.' GITHUB_OUTPUT="$out" bash "$dir/jail.sh" >/dev/null
if grep -q '^rel=\.$' "$out"; then
  echo 'ok jail rel dot'
else
  echo "FAIL jail rel dot: $(cat "$out")"
  fail=1
fi

action="$dir/action.yml"
uses_count="$(grep -cE '^[[:space:]]+- uses:' "$action" || true)"
# Swatinem is the only remaining external action; pin shape belongs to Dependabot and pinact.
if [ "$uses_count" -eq 1 ] &&
  grep -E '^[[:space:]]+- uses: Swatinem/rust-cache@[0-9a-f]{40} # v[0-9]+\.[0-9]+\.[0-9]+$' "$action" >/dev/null &&
  grep -F 'MODE: ${{ steps.plan.outputs.mode }}' "$action" >/dev/null &&
  grep -F 'TOOLCHAIN: ${{ inputs.rust-version }}' "$action" >/dev/null &&
  grep -F 'WORK_DIR: ${{ steps.workdir.outputs.path }}' "$action" >/dev/null &&
  grep -F 'COMPONENTS: ${{ inputs.components }}' "$action" >/dev/null &&
  grep -F 'TARGETS: ${{ inputs.targets }}' "$action" >/dev/null &&
  grep -F "if: steps.plan.outputs.mode == 'explicit'" "$action" >/dev/null &&
  grep -F 'RUSTUP_TOOLCHAIN' "$action" >/dev/null &&
  grep -F 'rustup show active-toolchain' "$action" >/dev/null &&
  grep -F 'bash "$GITHUB_ACTION_PATH/plan.sh"' "$action" >/dev/null &&
  grep -F 'bash "$GITHUB_ACTION_PATH/install.sh"' "$action" >/dev/null &&
  grep -F 'bash "$GITHUB_ACTION_PATH/jail.sh"' "$action" >/dev/null &&
  grep -F "default: ''" "$action" >/dev/null &&
  grep -F 'steps.resolve.outputs.toolchain' "$action" >/dev/null &&
  grep -F 'steps.resolve.outputs.rustc' "$action" >/dev/null &&
  grep -F 'workspaces: ${{ steps.workdir.outputs.rel }}' "$action" >/dev/null; then
  echo 'ok action wiring'
else
  echo 'FAIL action wiring'
  fail=1
fi

if [ -e "$dir/channel.sh" ] || grep -q 'channel\.sh' "$action"; then
  echo 'FAIL channel.sh remains or is referenced'
  fail=1
else
  echo 'ok no channel.sh'
fi

if grep -qE '^  (toolchain-file|channel):' "$action"; then
  echo 'FAIL obsolete toolchain-file input or channel output remains'
  fail=1
else
  echo 'ok no obsolete toolchain-file or channel'
fi

if grep -nE '0\.2\.122|1\.94' "$action" "$dir/plan.sh" "$dir/jail.sh" "$dir/install.sh"; then
  echo 'FAIL hardcoded version'
  fail=1
else
  echo 'ok no hardcoded version'
fi

if grep -n 'set -x' "$action" "$dir/plan.sh" "$dir/jail.sh" "$dir/install.sh"; then
  echo 'FAIL set -x'
  fail=1
else
  echo 'ok no set -x'
fi

if [ "$fail" -ne 0 ]; then
  echo 'setup-rust tests failed'
  exit 1
fi
echo 'setup-rust tests passed'
