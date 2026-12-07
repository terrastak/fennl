#!/usr/bin/env bash
# Ships one of Claude's pull requests (owner's choice 2026-12-07: "the faster we can turn around a
# coding change, the faster we can move on to the next one"): merges it the moment its "check"
# passes (format, lint, types and unit tests), then waits for the live deploy and says when it's
# live. Every browser test runs on main as it goes live ("Full browser tests"); Claude watches that
# separately and fixes anything red at once.
#
#   scripts/ship-pr.sh <pull request number>
#
# Prints "LIVE at <time>" and exits 0 once deployed ("NOTHING TO DEPLOY" for a change to documents
# only); prints what went wrong and exits 1 when a check fails, the merge is refused or the deploy
# fails. Follows new pushes to the pull request while it waits. Run it in the background.
set -u
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null || true)
[ -n "$repo" ] || repo=$(git remote get-url origin | sed -E 's#.*[:/]([^/]+/[^/.]+)(\.git)?$#\1#')
pr=${1:?usage: scripts/ship-pr.sh <pull request number>}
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

api -X POST "repos/$repo/pulls/$pr/ccr/ready_for_review" > /dev/null
merged=$(api -X PUT "repos/$repo/pulls/$pr/merge" -f merge_method=squash -f sha="$sha" --jq .sha)
if [ -z "$merged" ]; then
  echo "MERGE REFUSED for ${sha:0:7} (a newer push, or a conflict with main)"
  exit 1
fi
echo "MERGED ${merged:0:7} at $(date -u +%T)"

while :; do
  run=$(api "repos/$repo/actions/runs?head_sha=$merged" --jq '[.workflow_runs[] | select(.name == "CI")][0].id')
  if [ -n "$run" ] && [ "$run" != null ]; then
    deploy=$(api "repos/$repo/actions/runs/$run/jobs" \
      --jq '[.jobs[] | select(.name == "deploy")][0] | "\(.status) \(.conclusion)"')
    case "$deploy" in
      "completed success")
        echo "LIVE at $(date -u +%T)"
        exit 0
        ;;
      "completed skipped")
        echo "NOTHING TO DEPLOY (documents only)"
        exit 0
        ;;
      "completed "*)
        echo "DEPLOY FAILED ($deploy), run $run"
        exit 1
        ;;
    esac
  fi
  sleep 10
done
