#!/usr/bin/env bash
# Push the bot commit to main. Several scheduled workflows push to main
# (Instagram every 10 min, DJ calendars, Patreon, news ...). If another one
# pushes between our "pull --rebase" and "push", the push is rejected.
# So: rebase onto the latest main and try again, up to 5 times.
set -u
for i in 1 2 3 4 5; do
  git pull --rebase -q origin "${GITHUB_REF_NAME:-main}" && git push -q && exit 0
  git rebase --abort 2>/dev/null || true
  echo "Push attempt $i rejected, retrying ..."
  sleep $((i * 3 + RANDOM % 5))
done
echo "::error::Push failed after 5 attempts"
exit 1
