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
Http::fake([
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
$worker->run();
$worker->run();
$sends = Http::recorded(fn ($request) => str_ends_with($request->url(), '/smsapi'));
if ($sends->count() !== 1 || $sends->first()[0]->method() !== 'POST'
    || $sends->first()[0]->data() != ['api_key' => 'fixture', 'senderid' => 'Coffee', 'number' => '8801712345678',
        'type' => 'text', 'message' => 'Hosting.com campaign delivery test.']
    || DB::table('delivery_outbox')->where('state', 'delivered')->where('kind', 'sms')->count() !== 2
    || DB::table('message_inbox')->where('kind', 'sms')->count() !== 1) {
    throw new RuntimeException('Unexpected provider submission count or Test inbox replay.');
}
