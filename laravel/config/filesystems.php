<?php

declare(strict_types=1);

return [
    'default' => 'local',
    'disks' => [
        'local' => [
            'driver' => 'local',
            'root' => env('APP_ENV') === 'testing' ? env('TEST_STORAGE_ROOT', storage_path('app/private')) : storage_path('app/private'),
            'serve' => false,
            'throw' => true,
        ],
    ],
];
