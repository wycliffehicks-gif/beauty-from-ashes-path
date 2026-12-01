#!/usr/bin/env bash
# Run from a built project on a Linux CI runner. All application and browser
# code runs as the original unprivileged user with only loopback networking.
set -euo pipefail
: "${BFA_PLAYWRIGHT_MODULE:?Use the installed Playwright package directory}"
: "${BFA_CHROMIUM_EXECUTABLE:?Use the installed Chrome or Chromium executable}"
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
test -x "$BFA_CHROMIUM_EXECUTABLE"
test -s "$script_dir/../../.output/server/index.mjs"

test_home=$(mktemp -d)
trap 'rm -rf -- "$test_home"' EXIT
timeout --kill-after=10s 360s sudo --non-interactive unshare --net -- /bin/bash -c '
  set -eu
  /usr/sbin/ip link set lo up
  exec /usr/sbin/runuser -u "$1" -- /usr/bin/env -i PATH=/usr/bin:/bin HOME="$2" TMPDIR="$2" \
    BFA_PLAYWRIGHT_MODULE="$3" BFA_CHROMIUM_EXECUTABLE="$4" "$5" "$6"
' journey-browser "$(id -un)" "$test_home" "$BFA_PLAYWRIGHT_MODULE" "$BFA_CHROMIUM_EXECUTABLE" \
  "$(command -v node)" "$script_dir/check-journey-browser.cjs"
