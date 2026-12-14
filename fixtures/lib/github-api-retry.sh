# shellcheck shell=bash
# Retry one GitHub API read command for transient failures.
# Usage: github_api_retry <endpoint-label> <command>...
# The command's stdout is printed on success. Return 1 after transient
# failures are exhausted and 2 for a failure that must not be retried.
github_api_retry() {
  local endpoint="$1"
  shift
  local max_attempts=6 attempt=1 delay=2
  local out_file err_file err status network_re retryable status_text

  while ((attempt <= max_attempts)); do
    out_file="$(mktemp)"
    err_file="$(mktemp)"
    if "$@" >"$out_file" 2>"$err_file"; then
      cat "$out_file"
      rm -f "$out_file" "$err_file"
      return 0
    fi
    err="$(cat "$err_file")"
    rm -f "$out_file" "$err_file"

    status=''
    if [[ "$err" =~ HTTP\ ([0-9]{3}) ]]; then
      status="${BASH_REMATCH[1]}"
    elif [[ "$err" =~ returned\ error:\ ([0-9]{3}) ]]; then
      status="${BASH_REMATCH[1]}"
    fi

    retryable=1
    if [[ -n "$status" ]]; then
      if [[ "$status" == '429' || "$status" == 5?? ]]; then
        retryable=0
      fi
    else
      network_re='curl: \((5|6|7|18|28|35|52|55|56|92)\)|dial tcp|error connecting|connection reset|connection refused|network is unreachable|temporary failure|TLS handshake timeout|i/o timeout|unexpected EOF|EOF'
      if [[ "$err" =~ $network_re ]]; then
        retryable=0
      fi
    fi

    if ((retryable == 0)) && ((attempt < max_attempts)); then
      status_text="$status"
      [[ -n "$status_text" ]] || status_text='network'
      echo "github-api-retry: $endpoint attempt $attempt failed (status $status_text); retrying in ${delay}s" >&2
      sleep "$delay"
      attempt=$((attempt + 1))
      delay=$((delay * 2))
      ((delay > 30)) && delay=30
      continue
    fi

    if ((retryable == 0)); then
      status_text="$status"
      [[ -n "$status_text" ]] || status_text='network'
      echo "::error::github-api-retry: $endpoint failed after $attempt attempts; last status $status_text: $err" >&2
      return 1
    fi

    status_text="$status"
    [[ -n "$status_text" ]] || status_text='unknown'
    echo "::error::github-api-retry: $endpoint failed without retry; last status $status_text: $err" >&2
    return 2
  done
}
