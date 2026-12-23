<?php

declare(strict_types=1);

return [
    'default' => 'local',
    'disks' => [
        'local' => [
            'driver' => 'local',
            'root' => in_array(env('APP_ENV'), ['testing', 'enhance'], true) ? env('TEST_STORAGE_ROOT', storage_path('app/private')) : storage_path('app/private'),
            'serve' => false,
            'throw' => true,
        ],
    ],
];
