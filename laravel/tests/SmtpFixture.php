<?php

declare(strict_types=1);

use App\Services\Delivery\SmtpProbe;

require __DIR__.'/../vendor/autoload.php';

if (PHP_SAPI !== 'cli') {
    exit(1);
}

[$port, $secure, $certificate, $password] = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
$probe = new SmtpProbe('127.0.0.1', $port, $secure);
$probe->getStream()->setStreamOptions(['ssl' => ['cafile' => $certificate, 'peer_name' => 'preview.example.test']]);
try {
    exit($probe->verifyMailbox('fixture', $password) ? 0 : 1);
} catch (Throwable) {
    exit(1);
}
