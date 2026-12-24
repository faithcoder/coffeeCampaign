<?php

declare(strict_types=1);

namespace App\Services\Delivery;

use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;

final class SmtpProbe extends EsmtpTransport
{
    public function verifyMailbox(string $username, #[\SensitiveParameter] string $password, ?\Symfony\Component\Mime\Email $message = null): bool
    {
        if (!$username || $password === '') {
            return false;
        }
        $this->getStream()->setTimeout(8);
        $this->setRequireTls(true)->setUsername($username)->setPassword($password);
        try {
            $this->start();
            if (!isset($this->getCapabilities()['AUTH'])) {
                return false;
            }
            return $message === null || $this->send($message) !== null;
        } finally {
            $this->stop();
        }
    }
}
