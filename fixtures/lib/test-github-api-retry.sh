#!/usr/bin/env bash
set -euo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
fail=0
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
bin="$root/bin"
mkdir -p "$bin"

# shellcheck source=github-api-retry.sh
source "$dir/github-api-retry.sh"

cat >"$bin/gh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

state="${FAKE_GH_STATE:?}"
count=0
[[ -f "$state" ]] && count="$(cat "$state")"
count=$((count + 1))
printf '%s\n' "$count" >"$state"

case "${FAKE_GH_MODE:?}" in
  flaky502)
    if ((count <= 2)); then
      echo 'gh: Server Error (HTTP 502)' >&2
      exit 1
    fi
    printf '{"ok":true}\n'
    ;;
  always502)
    echo 'gh: Server Error (HTTP 502)' >&2
    exit 1
    ;;
  missing404)
    echo 'gh: Not Found (HTTP 404)' >&2
    exit 1
    ;;
  network)
    if ((count == 1)); then
      echo 'gh: error connecting to api.github.com: dial tcp: network is unreachable' >&2
      exit 1
    fi
    printf '{"ok":true}\n'
    ;;
  *)
    echo "fake gh: unknown mode '${FAKE_GH_MODE}'" >&2
    exit 2
    ;;
esac
EOF
chmod +x "$bin/gh"

cat >"$bin/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

state="${FAKE_CURL_STATE:?}"
count=0
[[ -f "$state" ]] && count="$(cat "$state")"
count=$((count + 1))
printf '%s\n' "$count" >"$state"

if ((count <= 2)); then
  echo 'curl: (22) The requested URL returned error: 502' >&2
  exit 1
fi
printf 'log body\n'
EOF
chmod +x "$bin/curl"

cat >"$bin/sleep" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$bin/sleep"

pass() {
  echo "ok $1"
}

fail_test() {
  echo "FAIL $1"
  fail=1
}

expect_eq() {
  local label="$1" got="$2" want="$3"
  if [[ "$got" == "$want" ]]; then
    pass "$label"
  else
    fail_test "$label: got '$got' want '$want'"
  fi
}

expect_contains() {
  local label="$1" haystack="$2" needle="$3"
  if [[ "$haystack" == *"$needle"* ]]; then
    pass "$label"
  else
    fail_test "$label: missing '$needle' in: $haystack"
  fi
}

run_gh() {
  local mode="$1"
  state="$root/gh-count"
  errfile="$root/stderr"
  : >"$state"
  : >"$errfile"
  set +e
  out="$(
    PATH="$bin:$PATH" \
      FAKE_GH_MODE="$mode" \
      FAKE_GH_STATE="$state" \
      github_api_retry 'repos/example/test/actions/runs/1/jobs' \
      gh api 'repos/example/test/actions/runs/1/jobs' --paginate \
      2>"$errfile"
  )"
  code=$?
  set -e
  err="$(cat "$errfile")"
  count="$(cat "$state")"
}

run_gh flaky502
expect_eq '502 twice then 200 exits zero' "$code" '0'
expect_eq '502 twice then 200 uses three attempts' "$count" '3'
expect_eq '502 twice then 200 returns stdout' "$out" '{"ok":true}'

run_gh always502
if [[ "$code" -ne 0 ]]; then pass 'always 502 exits non-zero'; else fail_test 'always 502 exits non-zero'; fi
expect_eq 'always 502 stops after six attempts' "$count" '6'
expect_contains 'always 502 names the endpoint' "$err" 'repos/example/test/actions/runs/1/jobs'
expect_contains 'always 502 names the last status' "$err" 'last status 502'
expect_contains 'always 502 names the attempt bound' "$err" 'after 6 attempts'

run_gh missing404
if [[ "$code" -ne 0 ]]; then pass '404 exits non-zero'; else fail_test '404 exits non-zero'; fi
expect_eq '404 fails at once' "$count" '1'
expect_contains '404 names the endpoint' "$err" 'repos/example/test/actions/runs/1/jobs'
expect_contains '404 names the status' "$err" 'last status 404'
expect_contains '404 says it was not retried' "$err" 'without retry'

run_gh network
expect_eq 'network error then 200 exits zero' "$code" '0'
expect_eq 'network error then 200 uses two attempts' "$count" '2'
expect_eq 'network error then 200 returns stdout' "$out" '{"ok":true}'

state="$root/curl-count"
errfile="$root/curl-stderr"
: >"$state"
: >"$errfile"
set +e
out="$(
  PATH="$bin:$PATH" \
    FAKE_CURL_STATE="$state" \
    github_api_retry 'repos/example/test/actions/jobs/2/logs' \
    curl -fsSL 'https://api.github.com/repos/example/test/actions/jobs/2/logs' \
    2>"$errfile"
)"
code=$?
set -e
err="$(cat "$errfile")"
count="$(cat "$state")"
expect_eq 'curl 502 twice then 200 exits zero' "$code" '0'
expect_eq 'curl 502 twice then 200 uses three attempts' "$count" '3'
expect_eq 'curl 502 twice then 200 returns stdout' "$out" 'log body'

if [[ "$fail" -ne 0 ]]; then
  echo 'github-api-retry tests failed'
  exit 1
fi
echo 'github-api-retry tests passed'
