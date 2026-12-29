#!/usr/bin/env bash
# Builds the static Storybook of examples/shadcn-ui and publishes it as the `gh-pages` branch, which
# GitHub Pages serves at https://<owner>.github.io/<repository>/ (see docs/pages.md).
#
#   scripts/deploy-pages.sh            build and publish
#   scripts/deploy-pages.sh --build    build into a temporary folder and check it, publish nothing
#
# It adds a commit on top of `gh-pages` (the first run creates the branch). It never forces a push
# and never touches this working tree. Environment:
#   REMOTE=origin        the remote that holds the branch
#   COMMIT_TRAILER=...   a line added at the end of the commit message
#   ALLOW_UNSYNCED=1     publish although this checkout is not the remote's main (a preview)
set -euo pipefail

mode=publish
case "${1:-}" in
  '') ;;
  --build) mode=build ;;
  *) echo "usage: $0 [--build]" >&2; exit 2 ;;
esac

remote="${REMOTE:-origin}"
branch=gh-pages
root="$(git rev-parse --show-toplevel)"
cd "$root"

# The site is what main is: a dirty tree or a branch that is not main would publish what nobody reviewed
if [ "$mode" = publish ] && [ "${ALLOW_UNSYNCED:-}" != 1 ]; then
  git fetch --quiet "$remote" main
  if [ -n "$(git status --porcelain)" ]; then echo "The working tree has changes. Commit or stash them." >&2; exit 1; fi
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse FETCH_HEAD)" ]; then
    echo "HEAD is not $remote/main. Check out main and pull (or set ALLOW_UNSYNCED=1)." >&2
    exit 1
  fi
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
site="$work/site"

(cd examples/shadcn-ui && npx storybook build --quiet -o "$site")

# Storybook writes the machine's first-run time into project.json; the site does not read it
rm -f "$site/project.json"
# GitHub Pages runs Jekyll on a branch unless told not to, and Jekyll drops files that start with "_"
touch "$site/.nojekyll"

# Nothing about this machine or its owner may be in what is published. This lists file names only
patterns=("$root" "$HOME" "/Users/" "/home/")
for key in user.email user.name; do
  value="$(git config --get "$key" || true)"
  if [ -n "$value" ]; then patterns+=("$value"); fi
done
leaks=0
for pattern in "${patterns[@]}"; do
  if grep -rIlF -- "$pattern" "$site" >"$work/leaks.txt" 2>/dev/null; then
    echo "The build contains a string that belongs to this machine or its owner, in:" >&2
    sed "s#^$site/#  #" "$work/leaks.txt" >&2
    leaks=1
  fi
done
if [ "$leaks" = 1 ]; then exit 1; fi

if [ "$mode" = build ]; then
  keep="$(dirname "$work")/story-editor-site-check"
  rm -rf "$keep"; cp -R "$site" "$keep"
  echo "Built and checked: $keep ($(du -sh "$keep" | cut -f1))"
  exit 0
fi

url="$(git remote get-url "$remote")"
pages="$work/pages"
if git ls-remote --exit-code --heads "$remote" "$branch" >/dev/null 2>&1; then
  git clone --quiet --branch "$branch" --single-branch "$url" "$pages"
else
  git init --quiet -b "$branch" "$pages"
  git -C "$pages" remote add origin "$url"
fi

# What is published replaces what was: every file of the branch goes, the build comes
find "$pages" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R "$site"/. "$pages"/
git -C "$pages" add --all
if git -C "$pages" diff --cached --quiet; then
  echo "The site is already up to date."
  exit 0
fi

message="Publish the sample site from $(git rev-parse --short HEAD)"
if [ -n "${COMMIT_TRAILER:-}" ]; then message="$message

$COMMIT_TRAILER"; fi
# The commit is made by whoever runs this, as the commits of this repository are (a fresh clone has
# no identity of its own, so the configured one is passed on). Where none is configured (a CI job
# gives its identity through GIT_AUTHOR_NAME and the like) nothing is passed, and nothing is made up:
# git would build one from the login and the host name (`user@host.local`) unless told not to, so
# it is told not to, and says "Author identity unknown" and the script stops
identity=(-c user.useConfigOnly=true)
name="$(git config --get user.name || true)"
email="$(git config --get user.email || true)"
if [ -n "$name" ]; then identity+=(-c "user.name=$name"); fi
if [ -n "$email" ]; then identity+=(-c "user.email=$email"); fi
git -C "$pages" ${identity[@]+"${identity[@]}"} commit --quiet -m "$message"
git -C "$pages" push --quiet origin "$branch"
echo "Published $(git -C "$pages" rev-parse --short HEAD) to $remote/$branch"
