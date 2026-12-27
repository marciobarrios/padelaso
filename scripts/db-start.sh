#!/bin/sh
# Start the local Supabase stack. On a Mac where Docker runs in Colima and
# Colima is stopped, start Colima first. Elsewhere (CI, Docker Desktop,
# Podman) this is plain `supabase start`. Extra arguments pass through.
#
# Starts only what the apps and tests use: Postgres, Auth, PostgREST, Realtime
# and the API gateway. `pnpm db:start --full` also starts Studio, Mailpit,
# Storage and the rest.
set -eu

if ! docker info >/dev/null 2>&1 && command -v colima >/dev/null 2>&1; then
  echo "Docker is not running; starting Colima..." >&2
  colima start
fi

if [ "${1:-}" = "--full" ]; then
  shift
else
  set -- -x storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor "$@"
fi

exec pnpm exec supabase start "$@"
