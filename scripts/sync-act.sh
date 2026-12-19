#!/usr/bin/env bash
# sync-pack.yml's `act` job runs this file from main's checkout (no credentials kept); the job and this
# file are pinned in scripts/lib/keyed-jobs.json, and scripts/lib/sync-act.test.mjs runs these same bytes.
# It trusts nothing from `plan` except which of the three actions to take (each re-checked against
# GitHub's own state), the studio's report file and SOURCE.md's prose. The report file is
# conformance/barkpark-studio.json.
# It finds the sync PR itself; checks the bundle, the commit's parent and both sides of every changed path;
# checks that every other pack file is Barkpark's own plain file, byte for byte, at the commit SOURCE.md
# names, on Barkpark's main and not older than main's; and writes the commit message, PR title and body itself.
# docs/decisions/0009-pack-syncs-itself.md
set -euo pipefail
branch=sync/barkpark-pack
new=refs/sync-pack/new
re_sha='^[0-9a-f]{40}$'
# fail, and deploy_push: the one place the deploy key is handled (a file only while each push runs, after
# every check on the bundle).
# shellcheck source=scripts/lib/deploy-push.sh
# (Its path by parameter expansion, a builtin: nothing forks while DEPLOY_KEY is still in the env.)
. "${BASH_SOURCE[0]%/*}/lib/deploy-push.sh"
plan="$RUNNER_TEMP/plan"
barkpark="${BARKPARK_GIT:-https://github.com/FRIKKern/barkpark}"

action=$(jq -r .action "$plan/plan.json")
# The sync PR, found here: this repo's (not a fork's) open PR from sync/barkpark-pack into main.
number=$(gh pr list --head "$branch" --base main --state open --json number,headRefName,baseRefName,isCrossRepository |
  jq -r --arg b "$branch" '[.[] | select((.isCrossRepository | not) and .headRefName == $b and .baseRefName == "main") | .number] | if length > 1 then "many" else (.[0] // "" | tostring) end')
[ "$number" != many ] || fail 'more than one sync PR is open'
asked=$(jq -r '.number // "" | tostring' "$plan/plan.json")
[ "$asked" = "$number" ] || fail "the plan names #$asked; the sync PR is #${number:-none}"

case "$action" in
  close)
    [ -n "$number" ] || { echo 'no sync PR open: nothing to close'; exit 0; }
    # Only while the PR's head holds main's pack, byte for byte. The branch goes too only when every commit
    # on it that main lacks is the job's own: github-actions[bot] as author and committer, and one of the
    # job's three messages. Anything else is a hand commit (accepted rows, say): the branch stays, and the
    # run summary names the commit.
    git fetch -q origin "+refs/heads/main:refs/sync-pack/main" "+refs/heads/$branch:refs/sync-pack/head" || fail "#$number's head cannot be fetched"
    git diff --quiet refs/sync-pack/main refs/sync-pack/head -- conformance/pack || fail "#$number's pack differs from main's: not closed"
    bot='41898282+github-actions[bot]@users.noreply.github.com'
    re_job="^(PortableDoc pack: sync from Barkpark [0-9a-f]{12}|Start the checks|Merge main into $branch)\$"
    hand=''
    while IFS=$'\t' read -r sha author committer subject; do
      [ "$author" = "$bot" ] && [ "$committer" = "$bot" ] && [[ $subject =~ $re_job ]] || hand+="${hand:+, }${sha:0:12}"
    done < <(git log --format='%H%x09%ae%x09%ce%x09%s' refs/sync-pack/main..refs/sync-pack/head)
    if [ -z "$hand" ]; then
      gh pr close "$number" --delete-branch --comment 'main already carries these files: nothing left to sync.'
      said="#$number closed; $branch deleted: every commit on it was the sync job's."
    else
      gh pr close "$number" --comment 'main already carries these files: nothing left to sync. The branch stays: it holds a commit the sync job did not make.'
      said="#$number closed; $branch stays: $hand on it is not the sync job's (a hand commit is kept, never deleted)."
    fi
    echo "$said"
    printf '%s\n' "$said" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
    ;;
  land)
    [ -n "$number" ] || { echo 'no sync PR open: nothing to land'; exit 0; }
    head=$(jq -r .head "$plan/plan.json")
    [[ $head =~ $re_sha ]] || fail "head $head"
    for wait in 5 10 15 20 25; do
      gh pr merge "$number" --squash --delete-branch --match-head-commit "$head" || true
      if [ "$(gh pr view "$number" --json state --jq .state)" = MERGED ]; then echo 'merged=true' >> "$GITHUB_OUTPUT"; exit 0; fi
      sleep "$wait"
    done
    fail "#$number is not merged after 5 tries"
    ;;
  push)
    git config user.name 'github-actions[bot]'
    git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
    main=$(jq -r .main "$plan/plan.json")
    [[ $main =~ $re_sha ]] || fail "main $main"
    git fetch -q origin main
    git merge-base --is-ancestor "$main" origin/main || fail "$main is not on main"
    lease=$(git ls-remote origin "refs/heads/$branch")
    lease=${lease%%[[:space:]]*}
    [ -z "$lease" ] || git fetch -q origin "$branch"
    { [ -f "$plan/sync.bundle" ] && git bundle verify -q "$plan/sync.bundle"; } || fail 'no valid sync.bundle'
    git fetch -q "$plan/sync.bundle" "HEAD:$new"
    [ "$(git cat-file -t "$new")" = commit ] || fail 'the bundle holds no commit'
    # One commit. With the sync PR open: on its current head with that main merged in (git redoes the
    # merge to check it; none when the head holds that main), so a hand commit there stays.
    # Without: straight on that main.
    read -r _ base extra <<<"$(git rev-list --parents -n 1 "$new")"
    if [ -z "$base" ] || [ -n "$extra" ]; then fail 'the sync commit is a merge'; fi
    if [ -n "$number" ]; then
      read -r _ ours theirs more <<<"$(git rev-list --parents -n 1 "$base")"
      if [ "$base" = "$lease" ] && git merge-base --is-ancestor "$main" "$lease"; then
        : # the PR's head already holds that main
      elif ! { [ "$ours" = "$lease" ] && [ "$theirs" = "$main" ] && [ -z "$more" ] && [ "$(git merge-tree --write-tree "$lease" "$main")" = "$(git rev-parse "$base^{tree}")" ]; }; then
        fail "the sync commit is not on #$number's head merged with main"
      fi
    else
      [ "$base" = "$main" ] || fail 'the sync commit is not on main'
    fi
    # Every changed path, renames as a delete and an add, so both sides are seen: under the pack or its
    # report, a plain file (100644) before and after, named in [A-Za-z0-9._/-], no . or .. segment.
    re_path='^(conformance/pack/[A-Za-z0-9._-][A-Za-z0-9._/-]*|conformance/barkpark-studio\.json)$'
    re_dot='(^|/)\.\.?(/|$)'
    re_mode='^(100644|000000)$'
    bad=''
    while IFS= read -r -d '' meta && IFS= read -r -d '' path; do
      read -r old mode _ _ status <<<"${meta#:}"
      [[ $old =~ $re_mode && $mode =~ $re_mode && $path =~ $re_path && ! $path =~ $re_dot ]] || bad+="$status $old $mode $path; "
    done < <(git diff --no-renames --raw -z "$base" "$new")
    [ -z "$bad" ] || fail "the sync commit changes what the pack never holds: $bad"
    # Every pack file but SOURCE.md: Barkpark's own plain file at the commit SOURCE.md names, on Barkpark's main
    # and not older than the one main's SOURCE.md names (commits and trees only, no file contents fetched).
    # conformance.mjs and its types sit in Barkpark's conformance/.
    re_source='commit `([0-9a-f]{40})`'
    [[ $(git cat-file blob "$new:conformance/pack/SOURCE.md") =~ $re_source ]] || fail 'SOURCE.md names no Barkpark commit'
    at=${BASH_REMATCH[1]}
    bp="$RUNNER_TEMP/barkpark.git"
    git init -q --bare "$bp"
    git -C "$bp" remote add origin "$barkpark"
    git -C "$bp" config remote.origin.promisor true
    git -C "$bp" config remote.origin.partialclonefilter blob:none
    git -C "$bp" fetch -q --filter=blob:none origin main
    bpmain=$(git -C "$bp" rev-parse FETCH_HEAD)
    git -C "$bp" merge-base --is-ancestor "$at" "$bpmain" || fail "Barkpark $at is not on Barkpark's main"
    if [[ $(git cat-file blob origin/main:conformance/pack/SOURCE.md 2>/dev/null || true) =~ $re_source ]]; then
      was=${BASH_REMATCH[1]}
      # Not on Barkpark's main any more: its history was rewritten; only a hand sync moves on from here.
      git -C "$bp" merge-base --is-ancestor "$was" "$bpmain" 2>/dev/null ||
        fail "Barkpark $was, which main's SOURCE.md names, is not on Barkpark's main (history rewritten?): sync by hand"
      git -C "$bp" merge-base --is-ancestor "$was" "$at" || fail "Barkpark $at is not a descendant of main's SOURCE commit $was"
    fi
    while IFS= read -r -d '' entry; do
      oid=${entry%%$'\t'*}
      oid=${oid##* }
      rel=${entry#*$'\t'conformance/pack/}
      case $rel in
        SOURCE.md) continue ;;
        conformance.mjs | conformance.d.mts) src=conformance/$rel ;;
        *) src=$rel ;;
      esac
      # Barkpark's entry itself, not the blob it points at: a plain file (100644), so a symlink there whose
      # target text is a pack file's bytes is refused.
      [ "$(git --literal-pathspecs -C "$bp" ls-tree --format='%(objectmode) %(objecttype) %(objectname)' "$at" -- "api/priv/portable_doc/$src")" = "100644 blob $oid" ] || bad+="$rel; "
    done < <(git ls-tree -r -z "$new" -- conformance/pack/)
    [ -z "$bad" ] || fail "the pack differs from Barkpark $at: $bad"
    # The words are act's own: the plan's commit message is dropped, its tree and parent kept.
    title="PortableDoc pack: sync from Barkpark ${at:0:12}"
    body="$RUNNER_TEMP/sync-body.md"
    printf '%s\n' "Written by \`scripts/pack-sync.mjs\` from [\`FRIKKern/barkpark\` ${at:0:12}](https://github.com/FRIKKern/barkpark/commit/$at) \`api/priv/portable_doc\`, and checked by \`scripts/sync-act.sh\`: every pack file but \`SOURCE.md\` is Barkpark's own at that commit. Barkpark is the source: fix the pack there, never here." \
      '' "If \`unit\` fails here, conformance rows moved: the studio renderer is behind Barkpark. Fix the renderer, or accept the rows on this branch (\`pnpm --dir app conformance:write\`) and say why. The run summary of the sync job lists the rows." > "$body"
    sync=$(git commit-tree "$new^{tree}" -p "$base" -m "$title")
    deploy_push "$sync:refs/heads/$branch" --force-with-lease="$branch:$lease"
    if [ -n "$number" ]; then
      gh pr edit "$number" --title "$title" --body-file "$body"
    else
      created=0
      said=$(gh pr create --head "$branch" --base main --title "$title" --body-file "$body" 2>&1) || created=$?
      printf '%s\n' "$said"
      if [ "$created" != 0 ]; then
        # GitHub's refusal to let Actions open PRs is the one failure that ends green: "Allow GitHub Actions to
        # create and approve pull requests" stays off on purpose (decision B, 2026-12-19), so a lead opens the
        # sync PR from the branch by hand and the next run edits it. Only once the branch is confirmed on
        # origin at the commit just pushed; anything else is red.
        [[ $said == *'not permitted to create or approve pull requests'* ]] || fail "The sync PR cannot be opened: gh pr create exited $created."
        remote=$(git ls-remote origin "refs/heads/$branch") || fail "$branch cannot be read back from origin after the push"
        remote=${remote%%[[:space:]]*}
        [ -n "$remote" ] || fail "$branch is not on origin after the push"
        [ "$remote" = "$sync" ] || fail "$branch is at $remote on origin, not at the pushed $sync"
        said="Branch ready, waiting for O2 to open the PR: $branch was pushed at $sync. GitHub Actions may not open PRs in this repo (a deliberate repo setting), so a lead must open the sync PR from $branch; the next run edits it."
        printf '::notice::%s\n' "$said" || fail 'the notice cannot be written'
        if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
          printf '%s\n' "$said" >> "$GITHUB_STEP_SUMMARY" || fail 'the step summary cannot be written'
        fi
        exit 0
      fi
      # A PR the workflow token opens starts no checks; a push by the deploy key does.
      start=$(git commit-tree "$sync^{tree}" -p "$sync" -m 'Start the checks')
      deploy_push "$start:refs/heads/$branch" --force-with-lease="$branch:$sync"
    fi
    ;;
  *) fail "unknown action $action" ;;
esac
