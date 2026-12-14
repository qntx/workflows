#!/usr/bin/env bash
set -euo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
fail=0
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
bin="$root/bin"
mkdir -p "$bin"

payload='hello verified download'
sha256="$(printf '%s' "$payload" | python3 -c 'import hashlib,sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())')"
wrong_sha256='0000000000000000000000000000000000000000000000000000000000000000'

cat >"$bin/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

out=''
url=''
max_time=''
connect_timeout=''
proto=''
proto_redir=''
while (($#)); do
  case "$1" in
    -o)
      out="$2"
      shift 2
      ;;
    --max-time)
      max_time="$2"
      shift 2
      ;;
    --connect-timeout)
      connect_timeout="$2"
      shift 2
      ;;
    --proto)
      proto="$2"
      shift 2
      ;;
    --proto-redir)
      proto_redir="$2"
      shift 2
      ;;
    -w)
      shift 2
      ;;
    http://* | https://*)
      url="$1"
      shift
      ;;
    *)
      shift
      ;;
  esac
done

state="${FAKE_CURL_STATE:?}"
count=0
[[ -f "$state" ]] && count="$(cat "$state")"
count=$((count + 1))
printf '%s\n' "$count" >"$state"

log="${FAKE_CURL_LOG:?}"
printf '%s\t%s\t%s\t%s\t%s\t%s\n' \
  "$count" "$url" "$max_time" "$connect_timeout" "$proto" "$proto_redir" >>"$log"

timeout_after() {
  local seconds="$1"
  /bin/sleep "$seconds"
  if [[ -n "$out" ]]; then
    : >"$out"
  fi
  printf '000'
  exit 28
}

status=200
rc=0
body="${FAKE_CURL_PAYLOAD:?}"
case "${FAKE_CURL_MODE:?}" in
  flaky403)
    if ((count <= 2)); then
      status=403
      body='forbidden'
    fi
    ;;
  always403)
    status=403
    body='forbidden'
    ;;
  mixed-transient)
    case "$count" in
      1)
        status=408
        body='timeout'
        ;;
      2)
        status=429
        body='rate limited'
        ;;
      3)
        status=500
        body='server error'
        ;;
      4)
        status=000
        body=''
        rc=7
        ;;
    esac
    ;;
  missing404)
    status=404
    body='not found'
    ;;
  success)
    ;;
  fallback)
    if [[ "$url" == *'/primary' ]]; then
      status=404
      body='not found'
    fi
    ;;
  hang-first)
    if ((count == 1)); then
      timeout_after "${max_time:-1}"
    fi
    ;;
  exhaust-primary)
    if [[ "$url" == *'/primary' ]]; then
      timeout_after "${max_time:-1}"
    fi
    ;;
  *)
    echo "fake curl: unknown mode '${FAKE_CURL_MODE}'" >&2
    exit 2
    ;;
esac

[[ -n "$out" ]] && printf '%s' "$body" >"$out"
printf '%s' "$status"
exit "$rc"
EOF
chmod +x "$bin/curl"

cat >"$bin/sha256sum" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
[[ "${1:-}" == '-c' ]] || exit 2
status=0
while IFS= read -r line; do
  want="$(printf '%s\n' "$line" | awk '{print $1}')"
  file="$(printf '%s\n' "$line" | awk '{print $2}')"
  got="$(python3 -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest())' "$file")"
  if [[ "$got" == "$want" ]]; then
    printf '%s: OK\n' "$file"
  else
    printf '%s: FAILED\n' "$file"
    status=1
  fi
done
exit "$status"
EOF
chmod +x "$bin/sha256sum"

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

expect_lt() {
  local label="$1" got="$2" limit="$3"
  if ((got < limit)); then
    pass "$label"
  else
    fail_test "$label: got '$got' want less than '$limit'"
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

run_download() {
  local mode="$1" sha="$2" url="$3" fallback_url="$4" fallback_sha="$5"
  local max_time="${6:-60}" attempt_timeout="${7:-30}"
  state="$root/curl-count"
  github_output="$root/github-output"
  artifact="$root/artifact"
  curl_log="$root/curl-log"
  : >"$state"
  : >"$github_output"
  : >"$curl_log"
  rm -f "$artifact"
  set +e
  out="$(
    env \
      PATH="$bin:$PATH" \
      FAKE_CURL_MODE="$mode" \
      FAKE_CURL_STATE="$state" \
      FAKE_CURL_LOG="$curl_log" \
      FAKE_CURL_PAYLOAD="$payload" \
      URL="$url" \
      SHA256="$sha" \
      FALLBACK_URL="$fallback_url" \
      FALLBACK_SHA256="$fallback_sha" \
      OUTPUT="$artifact" \
      MAX_TIME="$max_time" \
      ATTEMPT_TIMEOUT="$attempt_timeout" \
      GITHUB_OUTPUT="$github_output" \
      bash "$dir/download.sh" 2>&1
  )"
  code=$?
  set -e
  count="$(cat "$state")"
  [[ -n "$count" ]] || count=0
}

max_times_for() {
  awk -F '\t' -v url="$1" '$2 == url {if (out) out=out " " $3; else out=$3} END {print out}' "$curl_log"
}

run_download flaky403 "$sha256" 'https://example.test/artifact' '' ''
expect_eq '403 twice then 200 exits zero' "$code" '0'
expect_eq '403 twice then 200 uses three attempts' "$count" '3'
expect_contains '403 twice then 200 prints the successful attempt' "$out" 'primary attempt 3 succeeded'
expect_eq '403 twice then 200 writes the payload' "$(cat "$artifact")" "$payload"
expect_contains '403 twice then 200 reports primary source' "$(cat "$github_output")" 'source=primary'
first_curl_line="$(sed -n '1p' "$curl_log")"
IFS=$'\t' read -r _ logged_url logged_max_time logged_connect_timeout logged_proto logged_proto_redir <<<"$first_curl_line"
expect_eq 'curl URL is the input URL' "$logged_url" 'https://example.test/artifact'
expect_eq 'curl uses the per-attempt timeout' "$logged_max_time" '30'
expect_eq 'curl uses the connect timeout' "$logged_connect_timeout" '15'
expect_eq 'curl restricts protocols to HTTPS' "$logged_proto" '=https'
expect_eq 'curl restricts redirects to HTTPS' "$logged_proto_redir" '=https'

run_download mixed-transient "$sha256" 'https://example.test/artifact' '' ''
expect_eq '408 429 500 network then 200 exits zero' "$code" '0'
expect_eq 'mixed transient failures use five attempts' "$count" '5'
expect_contains 'mixed transient failures print the successful attempt' "$out" 'primary attempt 5 succeeded'
expect_eq 'mixed transient failures write the payload' "$(cat "$artifact")" "$payload"

run_download always403 "$sha256" 'https://example.test/artifact' '' ''
if [[ "$code" -ne 0 ]]; then pass 'always 403 exits non-zero'; else fail_test 'always 403 exits non-zero'; fi
expect_eq 'always 403 stops after five attempts' "$count" '5'
expect_contains 'always 403 names the attempt bound' "$out" 'after 5 attempts'
expect_contains 'always 403 names the last status' "$out" 'last status 403'

run_download success "$wrong_sha256" 'https://example.test/primary' 'https://example.test/fallback' "$sha256"
if [[ "$code" -ne 0 ]]; then pass 'checksum mismatch exits non-zero'; else fail_test 'checksum mismatch exits non-zero'; fi
expect_eq 'checksum mismatch does not retry or fall back' "$count" '1'
expect_contains 'checksum mismatch is terminal' "$out" 'sha256 mismatch'
expect_contains 'checksum mismatch says no retry' "$out" 'not retrying'

run_download fallback "$sha256" 'https://example.test/primary' 'https://example.test/fallback' "$sha256"
expect_eq 'primary failure can fall back' "$code" '0'
expect_eq 'fallback uses one attempt per source' "$count" '2'
expect_contains 'fallback prints the successful attempt' "$out" 'fallback attempt 1 succeeded'
expect_contains 'fallback reports fallback source' "$(cat "$github_output")" 'source=fallback'
expect_eq 'fallback writes the payload' "$(cat "$artifact")" "$payload"

run_download missing404 "$sha256" 'https://example.test/missing' '' ''
if [[ "$code" -ne 0 ]]; then pass '404 exits non-zero'; else fail_test '404 exits non-zero'; fi
expect_eq '404 fails at once' "$count" '1'
expect_contains '404 is non-retryable' "$out" 'non-retryable status 404'

run_download hang-first "$sha256" 'https://example.test/artifact' '' '' 3 1
expect_eq 'hung first attempt then success exits zero' "$code" '0'
expect_eq 'hung first attempt then success uses two attempts' "$count" '2'
expect_eq 'hung first attempt uses the per-attempt limit' "$(max_times_for 'https://example.test/artifact')" '1 1'
expect_contains 'hung first attempt prints the successful retry' "$out" 'primary attempt 2 succeeded'
expect_eq 'hung first attempt writes the payload' "$(cat "$artifact")" "$payload"

start_ns="$(python3 -c 'import time; print(time.monotonic_ns())')"
run_download exhaust-primary "$sha256" 'https://example.test/primary' 'https://example.test/fallback' "$sha256" 3 2
end_ns="$(python3 -c 'import time; print(time.monotonic_ns())')"
elapsed_ns=$((end_ns - start_ns))
expect_eq 'primary budget exhaustion falls back' "$code" '0'
expect_eq 'primary budget exhaustion uses two primary and one fallback attempt' "$count" '3'
expect_eq 'primary attempt limit is capped by the shrinking source budget' "$(max_times_for 'https://example.test/primary')" '2 1'
expect_eq 'fallback receives its own full source budget' "$(max_times_for 'https://example.test/fallback')" '2'
expect_lt 'primary plus fallback wall time stays inside both source budgets' "$elapsed_ns" '6000000000'
expect_contains 'fallback succeeds after the primary budget is exhausted' "$out" 'fallback attempt 1 succeeded'
expect_contains 'budget-exhaustion fallback reports fallback source' "$(cat "$github_output")" 'source=fallback'
expect_eq 'budget-exhaustion fallback writes the payload' "$(cat "$artifact")" "$payload"

run_download success "$sha256" 'http://example.test/artifact' '' ''
if [[ "$code" -ne 0 ]]; then pass 'http URL exits non-zero'; else fail_test 'http URL exits non-zero'; fi
expect_eq 'http URL fails before curl' "$count" '0'
expect_contains 'http URL names the scheme requirement' "$out" 'URL must start with https://'

run_download success "$sha256" 'https://example.test/primary' 'http://example.test/fallback' "$sha256"
if [[ "$code" -ne 0 ]]; then pass 'http fallback URL exits non-zero'; else fail_test 'http fallback URL exits non-zero'; fi
expect_eq 'http fallback URL fails before curl' "$count" '0'
expect_contains 'http fallback URL names the scheme requirement' "$out" 'FALLBACK_URL must start with https://'

action="$dir/action.yml"
if grep -F 'bash "$GITHUB_ACTION_PATH/download.sh"' "$action" >/dev/null \
  && grep -F 'steps.download.outputs.source' "$action" >/dev/null \
  && grep -F "default: '240'" "$action" >/dev/null \
  && grep -F "default: '120'" "$action" >/dev/null \
  && grep -F 'ATTEMPT_TIMEOUT: ${{ inputs.attempt-timeout }}' "$action" >/dev/null \
  && grep -F -- "--proto '=https'" "$dir/download.sh" >/dev/null \
  && grep -F -- "--proto-redir '=https'" "$dir/download.sh" >/dev/null \
  && grep -F -- '--connect-timeout 15' "$dir/download.sh" >/dev/null; then
  pass 'action wiring'
else
  fail_test 'action wiring'
fi

if [[ "$fail" -ne 0 ]]; then
  echo 'verified-download tests failed'
  exit 1
fi
echo 'verified-download tests passed'
