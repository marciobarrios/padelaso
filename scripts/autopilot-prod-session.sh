#!/usr/bin/env bash
# One run at a time for autopilot's logged-in production check (AUTOPILOT.md,
# "Production monitoring"). Supabase rotates the refresh token whenever the
# session renews, and replaying an older one revokes the whole session, so two
# runs must never load the saved state at the same time.
#
#   scripts/autopilot-prod-session.sh start    take the lock, load the state, open the app
#   scripts/autopilot-prod-session.sh finish   save the state, close the browser, release the lock
#   scripts/autopilot-prod-session.sh status   who holds the lock
#
# `start` prints a token; pass it to `finish`. Between the two, drive the
# browser with `agent-browser --session autopilot-padelaso ...`.
set -euo pipefail

AUTH_DIR="${AUTOPILOT_AUTH_DIR:-$HOME/.autopilot/auth}"
STATE="$AUTH_DIR/padelaso.json"
LOCK="$AUTH_DIR/padelaso.lock"
HOLDER="$AUTH_DIR/padelaso.lock.holder"
SESSION="autopilot-padelaso"
APP_URL="https://app.padelaso.com/"
WAIT_SECONDS="${AUTOPILOT_SESSION_WAIT:-300}"    # give up after 5 minutes
HOLD_SECONDS="${AUTOPILOT_SESSION_HOLD:-1200}"   # a crashed run frees the lock after 20 minutes

die() { echo "autopilot-prod-session: $*" >&2; exit "${2:-1}"; }

holder_pid() { [ -f "$HOLDER" ] && cut -d' ' -f1 "$HOLDER" || true; }
holder_token() { [ -f "$HOLDER" ] && cut -d' ' -f2 "$HOLDER" || true; }

# The lock is a flock(2) held by a detached Perl process, so it outlives this
# shell (agents drive the browser with separate commands between start and
# finish) and works the same on Linux and macOS, which has no flock(1) or
# setsid(1). Killing that process, or the hold running out, releases it.
cmd_start() {
  local label="${1:-unnamed run}"
  [ -f "$STATE" ] || die "no saved state at $STATE; ask the owner to sign in on this machine"
  command -v jq >/dev/null || die "jq is required"
  local token
  token="$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
  label="${label//[^A-Za-z0-9#._-]/_}"

  perl -MFcntl=:flock -MPOSIX=setsid -e '
    my ($lock, $holder, $token, $label, $wait, $hold) = @ARGV;
    defined(my $pid = fork) or die "fork: $!";
    exit 0 if $pid;
    setsid();
    open STDIN, "<", "/dev/null"; open STDOUT, ">", "/dev/null"; open STDERR, ">", "/dev/null";
    open(my $fh, ">>", $lock) or exit 1;
    my $deadline = time + $wait;
    until (flock($fh, LOCK_EX | LOCK_NB)) { exit 75 if time >= $deadline; sleep 1 }
    my @t = gmtime;
    my $now = sprintf("%04d-%02d-%02dT%02d:%02d:%02dZ", $t[5] + 1900, $t[4] + 1, @t[3, 2, 1, 0]);
    open(my $h, ">", "$holder.tmp") or exit 1;
    print $h "$$ $token $now $label\n";
    close $h;
    rename("$holder.tmp", $holder) or exit 1;
    sleep $hold;
  ' "$LOCK" "$HOLDER" "$token" "$label" "$WAIT_SECONDS" "$HOLD_SECONDS"

  local deadline=$((SECONDS + WAIT_SECONDS + 5))
  while [ "$(holder_token)" != "$token" ]; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      die "skipped: another run held the session lock for ${WAIT_SECONDS}s ($(cat "$HOLDER" 2>/dev/null || echo 'holder unknown'))" 75
    fi
    sleep 1
  done

  # A session left open by a crashed run would ignore --state and keep its old tokens.
  agent-browser --session "$SESSION" close >/dev/null 2>&1 || true
  if ! agent-browser --session "$SESSION" --state "$STATE" open "$APP_URL"; then
    agent-browser --session "$SESSION" close >/dev/null 2>&1 || true
    kill "$(holder_pid)" 2>/dev/null || true
    die "could not open $APP_URL; lock released, state unchanged"
  fi
  echo "LOCK_TOKEN=$token"
  echo "Lock held for at most ${HOLD_SECONDS}s. Finish with: scripts/autopilot-prod-session.sh finish $token"
}

cmd_finish() {
  local token="${1:-}"
  [ -n "$token" ] || die "usage: finish <LOCK_TOKEN from start>"
  local pid
  pid="$(holder_pid)"
  if [ "$(holder_token)" != "$token" ] || ! kill -0 "$pid" 2>/dev/null; then
    # Close our browser only if no other run holds the lock (it shares the session name).
    if ! { [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; }; then
      agent-browser --session "$SESSION" close >/dev/null 2>&1 || true
    fi
    die "the lock expired or belongs to another run; state NOT saved. Another run may have renewed the session meanwhile: report it."
  fi

  tmp="$(umask 077; mktemp "$AUTH_DIR/.padelaso.XXXXXX")"
  trap 'rm -f "$tmp" "$tmp.filtered"' EXIT
  agent-browser --session "$SESSION" state save "$tmp" >/dev/null

  # Keep only app.padelaso.com cookies and storage (no Google or other sites).
  (umask 077; jq '{
      cookies: [.cookies[] | select(.domain == "app.padelaso.com" or .domain == ".app.padelaso.com")],
      origins: [.origins[] | select(.origin == "https://app.padelaso.com")]
    }' "$tmp" > "$tmp.filtered")

  local saved="no"
  # A logged-out browser has no auth cookie: keep the old file instead of an empty one.
  if jq -e '[.cookies[].name | select(startswith("sb-") and contains("-auth-token"))] | length > 0' "$tmp.filtered" >/dev/null; then
    chmod 600 "$tmp.filtered"
    mv "$tmp.filtered" "$STATE"
    chmod 600 "$STATE"
    saved="yes"
  fi

  agent-browser --session "$SESSION" close >/dev/null 2>&1 || true
  kill "$pid" 2>/dev/null || true
  if [ "$saved" = yes ]; then
    echo "State saved to $STATE (mode 600); lock released."
  else
    echo "Logged out: state left as it was; lock released. Ask the owner to refresh the session." >&2
    exit 3
  fi
}

cmd_status() {
  local pid
  pid="$(holder_pid)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    echo "held: $(cut -d' ' -f3- "$HOLDER") (pid $pid)"
  else
    echo "free"
  fi
}

case "${1:-}" in
  start) shift; cmd_start "$@" ;;
  finish) shift; cmd_finish "$@" ;;
  status) cmd_status ;;
  *) die "usage: $0 start [label] | finish <token> | status" 2 ;;
esac
