#!/bin/bash
# Run locally in a clean checkout. Only the selected PHP release and compiled assets ship.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
    echo "Commit changes before packaging a release." >&2
    exit 1
fi
revision=$(git rev-parse HEAD)
out="$PWD/dist/campaign-$revision.tar.gz"
mkdir -p dist
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export COPYFILE_DISABLE=1
git archive "$revision" laravel/app laravel/artisan laravel/bootstrap laravel/config laravel/public \
    laravel/composer.json laravel/composer.lock laravel/enhance.env.example laravel/resources \
    laravel/routes laravel/storage migrations DEPLOYMENT.md DEVELOPMENT_GUIDELINES.md docs/enhance-laravel.md | tar -xf - -C "$work"
npm run build
mkdir -p "$work/dist"
cp -R dist/web "$work/dist/"
printf '%s\n' "$revision" > "$work/REVISION"
(
    cd "$work/laravel"
    composer install --quiet --no-interaction --no-dev --prefer-dist --optimize-autoloader
    composer check-platform-reqs --no-dev
    composer audit --locked --no-interaction
    test -f ../dist/web/index.html
    test ! -e .env
)
tar -czf "$work/bundle.tar.gz" -C "$work" REVISION laravel migrations dist DEPLOYMENT.md DEVELOPMENT_GUIDELINES.md docs
mv "$work/bundle.tar.gz" "$out"
(cd dist && if command -v sha256sum >/dev/null; then sha256sum "$(basename "$out")"; else shasum -a 256 "$(basename "$out")"; fi) > "$out.sha256"
cat "$out.sha256"
