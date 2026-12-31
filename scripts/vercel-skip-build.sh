#!/usr/bin/env bash
# Vercel's ignoreCommand for both web projects: exit 0 skips the build, exit 1
# builds. Each production deploy starts with cold functions, which cost far more
# CPU than warm ones, so a merge that can't change the site shouldn't make one.
#
# Compares with the last deploy that succeeded, not the previous commit, so a
# change whose deploy failed or was refused still goes out with the next merge.
# When in doubt, it builds.
#
# Usage: vercel-skip-build.sh <the other web app: app|marketing>
set -uo pipefail

last=${VERCEL_GIT_PREVIOUS_SHA:-}
# Empty on the first deploy. The same commit again is a redeploy someone asked
# for, such as after changing an environment variable.
if [ -z "$last" ] || [ "$last" = "${VERCEL_GIT_COMMIT_SHA:-}" ]; then
  echo "Building: nothing to compare with"
  exit 1
fi

# Listed by what can't affect the site, so a new folder builds by default.
if git diff --quiet "$last" HEAD -- ':/' \
  ":(top,exclude)apps/$1" ':(top,exclude)apps/mobile' ':(top,exclude)supabase' \
  ':(top,exclude).github' ':(top,exclude)plans' ':(top,exclude)advisor-plans' \
  ':(top,exclude,glob)*.md'; then
  echo "Skipping: nothing since $last changes this site"
  exit 0
fi
echo "Building: the site changed since $last"
exit 1
