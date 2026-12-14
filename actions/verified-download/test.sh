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
while (($#)); do
  case "$1" in
    -o)
      out="$2"
      shift 2
      ;;
    --max-time | -w)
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
  state="$root/curl-count"
  github_output="$root/github-output"
  artifact="$root/artifact"
  : >"$state"
  : >"$github_output"
  rm -f "$artifact"
  set +e
  out="$(
    env \
      PATH="$bin:$PATH" \
      FAKE_CURL_MODE="$mode" \
      FAKE_CURL_STATE="$state" \
      FAKE_CURL_PAYLOAD="$payload" \
      URL="$url" \
      SHA256="$sha" \
      FALLBACK_URL="$fallback_url" \
      FALLBACK_SHA256="$fallback_sha" \
      OUTPUT="$artifact" \
      MAX_TIME=60 \
      GITHUB_OUTPUT="$github_output" \
      bash "$dir/download.sh" 2>&1
  )"
  code=$?
  set -e
  count="$(cat "$state")"
}

run_download flaky403 "$sha256" 'https://example.test/artifact' '' ''
expect_eq '403 twice then 200 exits zero' "$code" '0'
expect_eq '403 twice then 200 uses three attempts' "$count" '3'
expect_contains '403 twice then 200 prints the successful attempt' "$out" 'primary attempt 3 succeeded'
expect_eq '403 twice then 200 writes the payload' "$(cat "$artifact")" "$payload"
expect_contains '403 twice then 200 reports primary source' "$(cat "$github_output")" 'source=primary'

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

action="$dir/action.yml"
if grep -F 'bash "$GITHUB_ACTION_PATH/download.sh"' "$action" >/dev/null \
  && grep -F 'steps.download.outputs.source' "$action" >/dev/null \
  && grep -F "default: '240'" "$action" >/dev/null; then
  pass 'action wiring'
else
  fail_test 'action wiring'
fi

if [[ "$fail" -ne 0 ]]; then
  echo 'verified-download tests failed'
  exit 1
fi
echo 'verified-download tests passed'
