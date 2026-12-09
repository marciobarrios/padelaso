#!/bin/sh
# Start the local Supabase stack. On a Mac where Docker runs in Colima and
# Colima is stopped, start Colima first. Elsewhere (CI, Docker Desktop,
# Podman) this is plain `supabase start`. Extra arguments pass through.
set -eu

if ! docker info >/dev/null 2>&1 && command -v colima >/dev/null 2>&1; then
  echo "Docker is not running; starting Colima..." >&2
  colima start
fi

exec pnpm exec supabase start "$@"
