#!/bin/bash
# Enhance GitHub build command. Only Enhance changes deploys/current.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
shared="${HOME:?Website home required}/campaign-shared"
die() { printf '%s\n' "$*" >&2; exit 1; }

if (( $# )); then
    [[ $# == 2 && ( $1 == --init-test || $1 == --upgrade-invoices ) && $2 =~ ^[a-zA-Z0-9_]+_test$ ]] ||
        die 'Usage: bash scripts/deploy-enhance.sh [--init-test|--upgrade-invoices DATABASE_test]'
fi
[[ -f "$shared/.env" && ! -L "$shared/.env" && -d "$shared/private" && ! -L "$shared/private" ]] ||
    die 'Prepare ~/campaign-shared/.env and private/ first. See docs/enhance-github.md.'
# Enhance can recreate deploys/<sha> before invoking this script. In that case
# current already points to a source-only checkout, with no PHP runtime left.
if [[ -e "$HOME/deploys/current" && . -ef "$HOME/deploys/current" ]]; then
    [[ $# == 0 ]] || die 'Never run a database upgrade or initialization on the active release.'
    head=$(git rev-parse --verify HEAD)
    [[ "$(pwd -P)" == "$(realpath "$HOME/deploys")/$head" &&
       ! -e laravel/vendor && ! -L laravel/vendor &&
       ! -e dist/web && ! -L dist/web ]] ||
        die 'Active release has existing build files or an unexpected path. Deploy a new commit.'
    echo 'Recovering a recreated source-only Enhance checkout. No migration requested.'
fi
[[ ! -e laravel/.env && ! -L laravel/.env && ! -e laravel/bootstrap/cache/config.php ]] ||
    die 'Use a fresh deployment checkout without an existing Laravel environment or config cache.'
for tool in php composer node npm; do
    command -v "$tool" >/dev/null || die "Missing build tool: $tool"
done
case "$(node -v)" in
    v22.*) node_version="$(node -v)"; minor="${node_version#v22.}" ;;
    *) die 'Select Node 22.12+ within the 22 series for this build.' ;;
esac
[[ "${minor%%.*}" -ge 12 ]] || die 'Select Node 22.12+ within the 22 series for this build.'

npm ci --include=dev --no-audit --no-fund
npm run typecheck
./node_modules/.bin/vite build
[[ -s dist/web/index.html && -s laravel/public/index.php ]] || die 'Missing frontend or PHP entry point.'
cd laravel
composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-progress
composer check-platform-reqs --no-dev
chmod -R u+rwX storage bootstrap/cache
php artisan campaign:check-build "$shared"
ln -s "$shared/.env" .env
php artisan optimize
php artisan campaign:check-build "$shared" --cached

if (( $# )); then
    if [[ $1 == --upgrade-invoices ]]; then
        php artisan campaign:upgrade-invoices "$2"
    else
        php artisan campaign:init-test "$2"
    fi
fi
php artisan campaign:verify
echo 'Enhance Test build verified. Publish laravel/public.'
