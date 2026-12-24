<?php

declare(strict_types=1);

use App\Services\Delivery\ProviderCheck;
use App\Services\Delivery\TestWorker;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

if (PHP_SAPI !== 'cli' || getenv('DB_DATABASE') !== 'enhance_test' || !str_starts_with(getenv('DB_SOCKET'), '/tmp/coffee-drill-')) {
    exit(1);
}
require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (config('database.connections.mariadb.unix_socket') !== getenv('DB_SOCKET')
    || config('database.connections.mariadb.database') !== 'enhance_test') {
    exit(1);
}
Http::preventStrayRequests();
config(['campaign.callback_enabled' => true, 'campaign.callback_url' => 'https://receiver.example.org/test',
    'campaign.callback_key' => bin2hex(random_bytes(32))]);
Http::fake([
    'https://receiver.example.org/test' => Http::sequence()->pushStatus(500)->pushStatus(204),
    'https://bulksmsbd.net/api/getBalanceApi' => Http::sequence()->push(['balance' => '19.50'])->push(['response_code' => 1032, 'balance' => 0]),
    'https://bulksmsbd.net/api/smsapi' => Http::response(['response_code' => 202]),
]);
if (app(ProviderCheck::class)->verify('sms') !== 'Balance 19.50') {
    exit(1);
}
try {
    app(ProviderCheck::class)->verify('sms');
    throw new RuntimeException('Accepted rejected balance check.');
} catch (Illuminate\Http\Exceptions\HttpResponseException $error) {
    if (!str_contains($error->getResponse()->getContent(), '1032')) {
        throw $error;
    }
}
$worker = app(TestWorker::class);
app(App\Services\Counter\TestOutbox::class)->enqueue('callback-fixture', 'upmind', [
    '_destination' => App\Services\Campaigns\Upmind::target(), 'event' => 'voucher.redeemed',
    'redemption' => ['reference' => 'R-FIXTURE'],
]);
$job = DB::table('delivery_outbox')->where('delivery_key', 'callback-fixture');
$worker->run();
if ($job->value('state') !== 'pending' || $job->value('attempts') !== 1) {
    throw new RuntimeException('Webhook did not schedule a retry.');
}
$job->update(['next_run' => DB::raw('UTC_TIMESTAMP(3)')]);
$worker->run();
if ($job->value('state') !== 'delivered' || $job->value('attempts') !== 2) {
    throw new RuntimeException('Webhook retry failed.');
}
$sends = Http::recorded(fn ($request) => str_ends_with($request->url(), '/smsapi'));
if ($sends->count() !== 1 || $sends->first()[0]->method() !== 'POST'
    || $sends->first()[0]->data() != ['api_key' => 'fixture', 'senderid' => 'Coffee', 'number' => '8801712345678',
        'type' => 'text', 'message' => 'Hosting.com campaign delivery test.']
    || DB::table('delivery_outbox')->where('state', 'delivered')->where('kind', 'sms')->count() !== 2
    || DB::table('message_inbox')->where('kind', 'sms')->count() !== 1) {
    throw new RuntimeException('Unexpected provider submission count or Test inbox replay.');
}
