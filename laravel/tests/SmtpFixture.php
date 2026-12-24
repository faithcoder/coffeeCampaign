<?php

declare(strict_types=1);

use App\Services\Delivery\SmtpProbe;

require __DIR__.'/../vendor/autoload.php';

if (PHP_SAPI !== 'cli') {
    exit(1);
}

[$port, $secure, $certificate, $password, $send] = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
$probe = new SmtpProbe('127.0.0.1', $port, $secure);
$probe->getStream()->setStreamOptions(['ssl' => ['cafile' => $certificate, 'peer_name' => 'preview.example.test']]);
try {
    $mail = $send ? (new Symfony\Component\Mime\Email())->from('from@example.test')->to('to@example.test')
        ->subject('Delivery fixture')->text('Loopback only') : null;
    exit($probe->verifyMailbox('fixture', $password, $mail) ? 0 : 1);
} catch (Throwable) {
    exit(1);
}
