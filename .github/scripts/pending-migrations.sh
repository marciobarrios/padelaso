#!/usr/bin/env bash
# Fails while a PR adds Supabase migrations that production hasn't applied.
#
# Compares the migration files the PR adds (BASE_SHA...HEAD_SHA) with the
# versions production has recorded, read from the Supabase Management API
# with SUPABASE_MIGRATIONS_READ_TOKEN: a token scoped to the production
# project with read-only Migrations permission (AUTOPILOT.md, "Migrations").
#
# Usage: BASE_SHA=... HEAD_SHA=... SUPABASE_PROJECT_REF=... SUPABASE_MIGRATIONS_READ_TOKEN=... pending-migrations.sh
set -euo pipefail

summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$@" >> "$GITHUB_STEP_SUMMARY"
  fi
}

# Added or renamed files: a renamed migration carries a new version.
diff=$(git diff --name-only --diff-filter=AR "$BASE_SHA...$HEAD_SHA" -- 'supabase/migrations/*.sql')
mapfile -t files <<< "$diff"

if [ -z "$diff" ]; then
  echo "This PR adds no migrations."
  summary "This PR adds no migrations."
  exit 0
fi

declare -A file_of=()
for file in "${files[@]}"; do
  name=$(basename "$file")
  version=${name%%_*}
  if ! [[ "$version" =~ ^[0-9]+$ ]]; then
    echo "::error file=$file::Migration file names start with a numeric version and an underscore (<version>_<name>.sql)."
    exit 1
  fi
  file_of[$version]=$file
done

if [ -z "${SUPABASE_MIGRATIONS_READ_TOKEN:-}" ]; then
  echo "::error title=Can't check production migrations::This PR adds migrations, but the SUPABASE_MIGRATIONS_READ_TOKEN secret isn't available to this run, so they can't be checked against production."
  exit 1
fi

applied=$(curl --silent --show-error --fail-with-body --max-time 30 \
    --header "Authorization: Bearer $SUPABASE_MIGRATIONS_READ_TOKEN" \
    "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/database/migrations" |
  jq --raw-output '.[].version')

pending=()
for version in $(printf '%s\n' "${!file_of[@]}" | sort); do
  if ! grep -qxF "$version" <<< "$applied"; then
    pending+=("$version")
  fi
done

summary "## Production migrations" "" "| Migration | Production |" "| --- | --- |"
for version in $(printf '%s\n' "${!file_of[@]}" | sort); do
  if printf '%s\n' "${pending[@]}" | grep -qxF "$version"; then state="pending"; else state="applied"; fi
  summary "| \`$(basename "${file_of[$version]}")\` | $state |"
done

if [ "${#pending[@]}" -eq 0 ]; then
  echo "Production has applied every migration this PR adds:" $(printf '%s\n' "${!file_of[@]}" | sort)
  exit 0
fi

for version in "${pending[@]}"; do
  echo "::error file=${file_of[$version]},title=Migration not applied in production::Version $version isn't in production's migration history. Apply it to production, recorded under version $version, before merging; then re-run this check."
done
summary "" "**Apply the pending migrations to production before merging**, recorded under each file's version, then re-run this check (\`gh workflow run production-migrations.yml\` re-runs it for every open PR)."
exit 1
