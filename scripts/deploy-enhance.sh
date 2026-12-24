#!/usr/bin/env bash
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
node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if (major!==22 || minor<12) process.exit(1)' ||
    die 'Select Node 22.12+ within the 22 series for this build.'
php -r 'exit(PHP_VERSION_ID >= 80400 && defined("PASSWORD_ARGON2ID") && extension_loaded("pdo_mysql")
    && function_exists("imagecreatefromwebp") && function_exists("imagecreatefrompng") && function_exists("imagejpeg") ? 0 : 1);' ||
    die 'Check PHP 8.4+, Argon2id, PDO MySQL and GD with WebP, PNG and JPEG.'
php -r 'foreach (array_slice($argv, 1) as $file) {
    if ((fileperms($file) & 0077) !== 0) exit(1);
}' "$shared" "$shared/.env" "$shared/private" || die 'Use 700 for private directories and 600 for .env.'

npm ci --include=dev --no-audit --no-fund
npm run typecheck
./node_modules/.bin/vite build
[[ -s dist/web/index.html && -s laravel/public/index.php ]] || die 'Missing frontend or PHP entry point.'
cd laravel
composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-progress
composer check-platform-reqs --no-dev
chmod -R u+rwX storage bootstrap/cache
ln -s "$shared/.env" .env
php -r '
require "vendor/autoload.php";
try {
    $settings = Dotenv\Dotenv::parse(file_get_contents(".env"));
} catch (Throwable $error) {
    exit(1);
}
foreach ($settings as $key => $value) {
    if (getenv($key) !== false && getenv($key) !== $value) {
        fwrite(STDERR, "Conflicting build environment variable: ".$key.PHP_EOL);
        exit(1);
    }
}
' || die 'Check shared .env syntax and remove conflicting panel variables.'
php artisan optimize
# Check resolved config so a panel override cannot silently select a different profile.
php -r '
require "vendor/autoload.php";
$app = require "bootstrap/app.php";
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!$app->configurationIsCached() || !$app->environment("enhance")
    || config("filesystems.disks.local.root") !== $argv[1]
    || !$app->routesAreCached()) exit(1);
if (!$app->make(App\Services\Auth\ClientAddress::class)->validConfiguration()) {
    fwrite(STDERR, "Set CLIENT_IP_MODE=direct with empty TRUSTED_PROXY_CIDRS, or proxy with verified CIDRs.".PHP_EOL);
    exit(1);
}
$app->make("encrypter");
' "$shared/private" || die 'Check the cached Enhance environment, IP mode, Test storage, APP_KEY and Upmind configuration.'

if (( $# )); then
    if [[ $1 == --upgrade-invoices ]]; then
        php artisan campaign:upgrade-invoices "$2"
    else
        php artisan campaign:init-test "$2"
    fi
fi
php artisan campaign:verify
echo 'Enhance Test build verified. Publish laravel/public.'
