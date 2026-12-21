#!/usr/bin/env bash
# Finds production deploys Vercel refused over the daily deployment limit,
# tells the owner in a GitHub issue, and asks Vercel to deploy main again.
#
# Vercel only reports a refusal as a failed commit status and never retries it
# (MAR-659), so this reads the statuses of the latest commits on main. A project
# is behind when its newest status, ignoring skipped builds, is a refusal.
#
# Usage: GH_TOKEN=... GH_REPO=owner/name GH_OWNER=owner \
#   [HOOK_PADELASO=...] [HOOK_PADELASO_MARKETING=...] redeploy-refused.sh
set -euo pipefail

title="Production is behind main: Vercel refused a deploy"

declare -A hooks=(
  [padelaso]=${HOOK_PADELASO:-}
  [padelaso-marketing]=${HOOK_PADELASO_MARKETING:-}
)

# shellcheck disable=SC2016 # GraphQL variables, not shell ones
history=$(gh api graphql -F owner="${GH_REPO%/*}" -F name="${GH_REPO#*/}" -F ref="${REF:-main}" -f query='
  query($owner: String!, $name: String!, $ref: String!) {
    repository(owner: $owner, name: $name) {
      object(expression: $ref) {
        ... on Commit {
          history(first: 50) {
            nodes { oid status { contexts { context state description } } }
          }
        }
      }
    }
  }')

# Prints the state and commit of the project's newest deploy: "refused",
# "success", or "other" when it's still running or its build failed.
newest_deploy() {
  jq --raw-output --arg context "Vercel – $1" '
    [.data.repository.object.history.nodes[]
      | .oid as $oid
      | .status.contexts[]?
      | select(.context == $context and (.description // "" | startswith("Skipped") | not))
      | (if (.description // "" | test("rate limited"; "i")) then "refused"
         elif .state == "SUCCESS" then "success"
         else "other" end) + " " + $oid]
    | first // "none -"' <<< "$history"
}

refused=()
recovered=true
list=""
for project in padelaso padelaso-marketing; do
  read -r state commit <<< "$(newest_deploy "$project")"
  echo "$project: $state at $commit"
  if [ "$state" = refused ]; then
    refused+=("$project")
    list+="- \`$project\`, at $commit"$'\n'
  elif [ "$state" = other ]; then
    recovered=false
  fi
done

issue=$(gh api --method GET "repos/$GH_REPO/issues" -f state=open -f creator='github-actions[bot]' -F per_page=100 |
  jq --raw-output --arg title "$title" '[.[] | select(.title == $title)] | first // empty | .number')

if [ "${#refused[@]}" -eq 0 ]; then
  if [ -n "$issue" ] && "$recovered"; then
    gh issue close "$issue" --comment "Production has a newer deploy of every project."
  fi
  exit 0
fi

if [ -z "$issue" ]; then
  gh issue create --title "$title" --assignee "$GH_OWNER" --body "Vercel refused these production deploys because the team used up its 100 deployments in 24 hours:

$list
The \`Redeploy refused\` workflow asks Vercel to deploy \`main\` again every hour, and closes this issue once it does. To see what used up the limit, read the **Vercel Preview** section of AUTOPILOT.md."
fi

failed=0
for project in "${refused[@]}"; do
  if [ -z "${hooks[$project]}" ]; then
    echo "::error::No deploy hook for $project. Redeploy it by hand and add the missing secret (see AUTOPILOT.md)."
    failed=1
  # The URL is a secret: keep curl's own output, which can name it, off the log.
  elif curl --silent --fail --max-time 30 --request POST "${hooks[$project]}" > /dev/null; then
    echo "Asked Vercel to deploy $project again"
  else
    echo "::error::The deploy hook of $project failed."
    failed=1
  fi
done
exit "$failed"
