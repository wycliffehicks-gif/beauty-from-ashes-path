#!/usr/bin/env bash
# Run from a source checkout. This script creates its own local PostgreSQL cluster.
set -euo pipefail
umask 077

if [[ "$(id -u)" == 0 ]]; then
  echo "Run as a nonroot user so initdb can own its disposable cluster." >&2
  exit 2
fi

pg_bin=${BFA_TEST_PG_BIN:-}
if [[ -z "$pg_bin" ]] && command -v pg_config >/dev/null; then
  pg_bin=$(pg_config --bindir)
fi
for tool in initdb pg_ctl postgres psql; do
  if [[ "$pg_bin" != /* || ! -x "$pg_bin/$tool" ]]; then
    echo "Native PostgreSQL binaries are required. Set BFA_TEST_PG_BIN to their absolute directory." >&2
    exit 2
  fi
done

script_dir=$(cd -- "$(dirname -- "$0")" && pwd -P)
repo_dir=$(cd -- "$script_dir/../../.." && pwd -P)
cd -- "$repo_dir"
fixture_dir=$(mktemp -d /tmp/bfa-typed.XXXXXXXX)
cluster="$fixture_dir/cluster"
socket="$fixture_dir/socket"
mkdir "$socket" "$fixture_dir/logs" "$fixture_dir/client"
isolated=(env -i PATH=/usr/bin:/bin HOME="$fixture_dir/client" LANG=C LC_ALL=C)
cleanup() {
  local exit_status=$?
  if [[ -f "$cluster/postmaster.pid" ]]; then
    if ! "${isolated[@]}" "$pg_bin/pg_ctl" -D "$cluster" -m fast -w stop; then
      echo "Could not verify database shutdown. Preserved fixture at $fixture_dir." >&2
      exit 1
    fi
  fi
  if [[ -e "$cluster/postmaster.pid" || -S "$socket/.s.PGSQL.55432" ]]; then
    echo "Database cleanup incomplete. Preserved fixture at $fixture_dir." >&2
    exit 1
  fi
  rm -r -- "$fixture_dir"
  exit "$exit_status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"${isolated[@]}" "$pg_bin/initdb" -D "$cluster" -U bfa_test --no-locale --encoding=UTF8 \
  --auth-local=trust --auth-host=reject > "$fixture_dir/logs/initdb.log"
"${isolated[@]}" "$pg_bin/pg_ctl" -D "$cluster" -l "$fixture_dir/logs/server.log" \
  -o "-c listen_addresses='' -c unix_socket_directories='$socket' -c unix_socket_permissions=0700 -p 55432" -w start
"${isolated[@]}" timeout --signal=INT --kill-after=5s 110s python3 -I \
  "$script_dir/typed-sender-concurrency.py" "$pg_bin/psql" "$socket" "$fixture_dir/logs"
