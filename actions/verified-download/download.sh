#!/usr/bin/env bash
# verified-download: download a pinned artifact with bounded retries and
# verify its SHA-256. Environment: URL, SHA256, OUTPUT, optional
# FALLBACK_URL/FALLBACK_SHA256, optional MAX_TIME (default 240 seconds).
set -euo pipefail

usage_error() {
  echo "::error::verified-download: $1" >&2
  exit 2
}

: "${URL:?verified-download requires URL}"
: "${SHA256:?verified-download requires SHA256}"
: "${OUTPUT:?verified-download requires OUTPUT}"
FALLBACK_URL="${FALLBACK_URL:-}"
FALLBACK_SHA256="${FALLBACK_SHA256:-}"
MAX_TIME="${MAX_TIME:-240}"

[[ -n "$URL" ]] || usage_error 'URL must not be empty'
[[ "$SHA256" =~ ^[0-9a-fA-F]{64}$ ]] || usage_error 'SHA256 must be 64 hexadecimal characters'
[[ -n "$OUTPUT" ]] || usage_error 'OUTPUT must not be empty'
[[ "$MAX_TIME" =~ ^[0-9]+$ ]] || usage_error "MAX_TIME must be a positive integer, got '$MAX_TIME'"
((MAX_TIME > 0)) || usage_error "MAX_TIME must be positive, got '$MAX_TIME'"
if [[ -n "$FALLBACK_URL" ]]; then
  [[ "$FALLBACK_SHA256" =~ ^[0-9a-fA-F]{64}$ ]] || usage_error 'FALLBACK_SHA256 must be 64 hexadecimal characters when FALLBACK_URL is set'
elif [[ -n "$FALLBACK_SHA256" ]]; then
  usage_error 'FALLBACK_SHA256 requires FALLBACK_URL'
fi

max_attempts=5
deadline=$((SECONDS + MAX_TIME))
mkdir -p "$(dirname -- "$OUTPUT")"

retryable_download_failure() {
  local status="$1" rc="$2"
  case "$status" in
    403 | 408 | 429 | 5??)
      return 0
      ;;
  esac
  if ((rc != 0)); then
    case "$status" in
      400 | 401 | 402 | 404 | 405 | 406 | 407 | 409 | 410 | 411 | 412 | 413 | 414 | 415 | 416 | 417 | 418 | 421 | 422 | 423 | 424 | 425 | 426 | 428 | 431 | 451)
        return 1
        ;;
      *)
        return 0
        ;;
    esac
  fi
  return 1
}

print_curl_error() {
  local err="$1"
  if [[ -n "$err" ]]; then
    printf 'verified-download: last curl error: %s\n' "$err" >&2
  fi
}

# Returns 0 after a verified download, 1 after a download failure, and 2
# after a checksum mismatch. A mismatch is terminal: it is never retried and
# never falls through to another source.
download_one() {
  local url="$1" sha256="$2" label="$3"
  local attempt=1 delay=2 status rc remaining sleep_for err_file err

  while ((attempt <= max_attempts)); do
    remaining=$((deadline - SECONDS))
    if ((remaining <= 0)); then
      echo "::error::verified-download: $label $url exhausted the ${MAX_TIME}s total time limit before attempt $attempt" >&2
      return 1
    fi

    rm -f -- "$OUTPUT"
    err_file="$(mktemp)"
    set +e
    status="$(curl -sS -L --max-time "$remaining" -o "$OUTPUT" -w '%{http_code}' "$url" 2>"$err_file")"
    rc=$?
    set -e
    err="$(cat "$err_file")"
    rm -f "$err_file"
    [[ "$status" =~ ^[0-9]{3}$ ]] || status='000'

    if ((rc == 0)) && [[ "$status" == 2?? ]]; then
      if printf '%s  %s\n' "$sha256" "$OUTPUT" | sha256sum -c; then
        echo "verified-download: $label attempt $attempt succeeded for $url"
        return 0
      fi
      echo "::error::verified-download: sha256 mismatch for $url; not retrying" >&2
      return 2
    fi

    rm -f -- "$OUTPUT"
    if ! retryable_download_failure "$status" "$rc"; then
      echo "::error::verified-download: $label failed to download $url with non-retryable status $status (curl exit $rc)" >&2
      print_curl_error "$err"
      return 1
    fi

    if ((attempt == max_attempts)); then
      break
    fi
    remaining=$((deadline - SECONDS))
    if ((remaining <= 0)); then
      break
    fi
    sleep_for="$delay"
    ((sleep_for > remaining)) && sleep_for="$remaining"
    echo "verified-download: $label attempt $attempt failed for $url (status $status, curl exit $rc); retrying in ${sleep_for}s" >&2
    sleep "$sleep_for"
    attempt=$((attempt + 1))
    delay=$((delay * 2))
    ((delay > 30)) && delay=30
  done

  echo "::error::verified-download: $label failed to download $url after $attempt attempts; last status $status, curl exit $rc" >&2
  print_curl_error "$err"
  return 1
}

source=''
if download_one "$URL" "$SHA256" primary; then
  source='primary'
else
  primary_rc=$?
  if ((primary_rc == 2)); then
    exit 1
  fi
  if [[ -z "$FALLBACK_URL" ]]; then
    exit 1
  fi
  echo "::warning::verified-download: primary download failed; trying the fallback" >&2
  if download_one "$FALLBACK_URL" "$FALLBACK_SHA256" fallback; then
    source='fallback'
  else
    exit 1
  fi
fi

if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  printf 'source=%s\n' "$source" >>"$GITHUB_OUTPUT"
fi
echo "verified-download: sha256 verified for $OUTPUT"
