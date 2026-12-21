#!/usr/bin/env bash
# Gets one of Claude's pull requests ready for the owner (owner's choice 2026-12-21: "for merges
# into the main/live, the PRs are approved by me first"): waits for its "check" (format, lint,
# types and unit tests) and its preview, then marks it ready for review. It never merges: the owner
# tries the preview and merges, and only then does the live app change.
#
#   scripts/ready-pr.sh <pull request number>
#
# Prints "READY <preview address>" and exits 0 once the check passed and the preview is built from
# the pull request's newest push; prints what went wrong and exits 1 when the check fails. Follows
# new pushes to the pull request while it waits. Run it in the background.
set -u
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null || true)
[ -n "$repo" ] || repo=$(git remote get-url origin | sed -E 's#.*[:/]([^/]+/[^/.]+)(\.git)?$#\1#')
pr=${1:?usage: scripts/ready-pr.sh <pull request number>}
api() { gh api "$@" 2>/dev/null; }

sha=$(api "repos/$repo/pulls/$pr" --jq .head.sha)
while :; do
  state=$(api "repos/$repo/commits/$sha/check-runs?check_name=check" \
    --jq '.check_runs[0] | "\(.status) \(.conclusion)"')
  case "$state" in
    "completed success") break ;;
    "completed cancelled") ;; # replaced by a newer push: followed below
    "completed "*)
      # A newer push replaces a failed check: follow it rather than stop.
      now=$(api "repos/$repo/pulls/$pr" --jq .head.sha)
      if [ -z "$now" ] || [ "$now" = "$sha" ]; then
        echo "CHECK FAILED ($state) on ${sha:0:7}"
        exit 1
      fi
      sha=$now
      continue
      ;;
  esac
  sleep 10
  now=$(api "repos/$repo/pulls/$pr" --jq .head.sha)
  [ -n "$now" ] && sha=$now
done

# The preview comment names the push it was built from.
while :; do
  preview=$(api "repos/$repo/issues/$pr/comments" \
    --jq "[.[] | select(.body | startswith(\"**Preview:**\")) | select(.body | contains(\"${sha:0:7}\"))][-1].body")
  if [ -n "$preview" ] && [ "$preview" != null ]; then break; fi
  sleep 10
done
url=$(printf '%s' "$preview" | grep -oE 'https://[^ )]+' | head -1)

api -X POST "repos/$repo/pulls/$pr/ccr/ready_for_review" > /dev/null
echo "READY $url (${sha:0:7})"
