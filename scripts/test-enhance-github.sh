#!/usr/bin/env bash
# Called inside the socket-only MariaDB drill with an empty github_test database.
set -euo pipefail
umask 077
[[ "$1" == /tmp/coffee-drill-* && -S "$1/mysql.sock" ]]
# The legacy test harness exports a loopback APP_URL and its own Test keys.
unset APP_URL APP_MODE TEST_VOUCHER_EMAIL_OWNER TEST_ENCRYPTION_KEY TEST_SIGNING_SECRET
source_dir=$PWD
export npm_config_cache="$(npm config get cache)"
export COMPOSER_CACHE_DIR="$(composer config --global cache-dir)"
export COMPOSER_HOME="$(composer config --global home)"
export HOME="$1/website"
shared="$HOME/campaign-shared"
mkdir -p "$shared/private" "$HOME/deploys"
php -r '
$s=file_get_contents("laravel/enhance.env.example");
foreach (["APP_KEY"=>"base64:".base64_encode(random_bytes(32)), "TEST_SIGNING_SECRET"=>bin2hex(random_bytes(32)),
    "TEST_ENCRYPTION_KEY"=>bin2hex(random_bytes(32)), "DB_HOST"=>"localhost", "DB_DATABASE"=>"github_test",
    "DB_USERNAME"=>"root", "DB_SOCKET"=>$argv[1], "TEST_STORAGE_ROOT"=>$argv[2],
    "CLIENT_IP_MODE"=>"direct", "TRUSTED_PROXY_CIDRS"=>""] as $key=>$value) {
    $s=preg_replace("/^".$key."=.*$/m", $key."=".$value, $s);
}
fwrite(fopen($argv[3],"x"),$s);
' "$1/mysql.sock" "$shared/private" "$shared/.env"
cp "$shared/.env" "$1/original.env"
echo test > "$shared/private/marker"
for release in first second; do
    candidate="$HOME/deploys/$release"
    mkdir "$candidate"
    git archive HEAD laravel migrations web scripts package.json package-lock.json vite.config.ts tsconfig.json server tests | tar -xf - -C "$candidate"
    cp "$source_dir/scripts/deploy-enhance.sh" "$candidate/scripts/"
    (
        cd "$candidate"
        if [[ $release == first ]]; then
            if bash scripts/deploy-enhance.sh --init-test coffee_production; then exit 1; fi
            bash scripts/deploy-enhance.sh --init-test github_test
        else
            bash scripts/deploy-enhance.sh
            [[ "$HOME/deploys/current" -ef "$HOME/deploys/first" ]]
        fi
        [[ laravel/.env -ef "$shared/.env" && -s dist/web/index.html && -f laravel/bootstrap/cache/config.php ]]
        cmp "$shared/.env" "$1/original.env"
        [[ -f "$shared/private/marker" ]]
        cd laravel
        php artisan campaign:operations
        php artisan campaign:deliver
    )
    if [[ $release == first ]]; then ln -s "$candidate" "$HOME/deploys/current"; fi
done
echo 'Direct GitHub initial build and follow-up passed with shared keys and private files.'
