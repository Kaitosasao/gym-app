#!/usr/bin/env bash
# Tries the tables, rules and trigger of supabase/migrations on a real Postgres,
# with a stand-in for Supabase's own auth and storage tables.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bin="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)}"
work="$(mktemp -d)"
as() { if [ "$(id -u)" = 0 ]; then chown -R postgres "$work"; su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
trap 'as "$bin/pg_ctl -D $work/data -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
chmod 755 "$work"
as "$bin/initdb -D $work/data -A trust -U postgres" >/dev/null
as "$bin/pg_ctl -D $work/data -o \"-k $work -c listen_addresses=''\" -l $work/log -w start" >/dev/null
sql() { "$bin/psql" -h "$work" -U postgres -v ON_ERROR_STOP=1 -q -X "$@"; }
sql -f "$here/supabase-stand-in.sql"
for pass in 1 2; do for f in "$here"/../../supabase/migrations/*.sql; do sql -f "$f" 2>/dev/null || sql -f "$f"; done; done
sql -f "$here/rules.test.sql"
echo 'Server rules: all checks passed.'
