#!/usr/bin/env bash
# Exercise the pre-build gates only. Never install packages or access MariaDB.
set -euo pipefail
export HOME
HOME=$(mktemp -d)
trap 'rm -rf "$HOME"' EXIT
mkdir -p "$HOME/campaign-shared/private" "$HOME/deploys"
touch "$HOME/campaign-shared/.env"
candidate="$HOME/deploys/$(git rev-parse HEAD)"
mkdir -p "$candidate/scripts" "$candidate/laravel"
export GIT_DIR="$(git rev-parse --absolute-git-dir)"
sed '/^for tool in /,$d' scripts/deploy-enhance.sh > "$candidate/scripts/check.sh"
check() { bash "$candidate/scripts/check.sh" "$@"; }
reject() { if check "$@" >/dev/null 2>&1; then exit 1; fi; }
check
ln -s "$candidate" "$HOME/deploys/current"
check | grep 'Recovering a recreated'
reject --init-test github_test
reject --upgrade-invoices github_test
touch "$candidate/laravel/.env"
reject
mkdir "$candidate/laravel/vendor"
mv "$candidate/laravel/.env" "$HOME/marker"
reject
echo 'Active checkout checks passed.'
