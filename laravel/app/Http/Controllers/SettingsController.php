<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Counter\TestOutbox;
use App\Services\Delivery\Credentials;
use App\Services\Delivery\ProviderCheck;
use App\Services\Delivery\Templates;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class SettingsController
{
    public function __construct(private Templates $templates, private Credentials $credentials, private ProviderCheck $provider)
    {
    }

    private function manage(CampaignUser $actor): bool
    {
        return $actor->staffAccess || (!$this->provider->enabled('email') && !$this->provider->enabled('sms')
            && !DB::table('users')->where(['email' => Access::OWNER, 'role' => 'admin'])->exists());
    }

    private function authorize(Request $request, bool $staff = false): string
    {
        $actor = $request->user();
        if ($staff ? !$actor->staffAccess : !$this->manage($actor)) {
            Access::reject(403, 'staff_only', 'Sign in with an administrator password.');
        }
        if (!$actor->recent) {
            Access::reject(403, 'reauthenticate', 'Sign in again to manage credentials.');
        }
        Access::limit('delivery-settings:'.$actor->id, 20, 3600);
        return $actor->id;
    }

    private function fields(Request $request, array $rules): array
    {
        if (array_diff_key($request->all(), $rules)) {
            Access::reject(422, 'invalid_fields', 'Unexpected fields.');
        }
        return $request->validate($rules);
    }

    public function access(Request $request): JsonResponse
    {
        $actor = $request->user();
        return response()->json([
            'mode' => 'test', 'revision' => DB::table('delivery_mode')->where('id', 1)->value('revision') ?? 0,
            'broad' => ['email' => false, 'sms' => false], 'superUser' => $actor->superUser,
            'staff' => $actor->staffAccess, 'manage' => $this->manage($actor), 'keyReady' => true,
            'email' => $this->provider->enabled('email'), 'sms' => $this->provider->enabled('sms'),
        ]);
    }

    public function index(): JsonResponse
    {
        $rows = DB::table('delivery_settings')->selectRaw('channel,revision,configuration,encrypted_secret IS NOT NULL AS configured')->get();
        return response()->json($rows->map(fn ($row) => $this->credentials->listing($row)));
    }

    public function save(Request $request): JsonResponse
    {
        return response()->json($this->credentials->save($this->authorize($request), $request->all()));
    }

    public function mode(Request $request): JsonResponse
    {
        $actor = $this->authorize($request, true);
        $data = $this->fields($request, ['mode' => 'required|in:test,live', 'revision' => 'required|integer:strict|min:0']);
        if ($data['mode'] !== 'test') {
            Access::reject(422, 'restricted', 'Live delivery is disabled on this Test site.');
        }
        return response()->json(DB::transaction(function () use ($actor, $data) {
            DB::table('delivery_mode')->insertOrIgnore(['id' => 1]);
            if (!DB::table('delivery_mode')->where('id', 1)->where($data)->increment('revision')) {
                Access::reject(409, 'stale', 'Delivery mode changed. Refresh this page.');
            }
            $data['revision']++;
            Access::audit($actor, 'delivery.mode', '1', $data);
            return $data;
        }));
    }

    public function provider(Request $request): JsonResponse
    {
        $actor = $this->authorize($request, true);
        $channel = $this->fields($request, ['channel' => 'required|in:email,sms'])['channel'];
        Access::audit($actor, 'provider.check', $channel);
        return response()->json(['message' => $this->provider->verify($channel)]);
    }

    public function check(Request $request, TestOutbox $outbox, string $action): JsonResponse
    {
        $actor = $this->authorize($request);
        $rules = ['channel' => 'required|in:email,sms', 'revision' => 'required|integer:strict|min:1'];
        $data = $this->fields($request, $rules + ($action === 'sample' ? ['sampleId' => 'required|uuid'] : []));
        return response()->json(DB::transaction(function () use ($actor, $data, $outbox) {
            $channel = $data['channel'];
            $revision = $data['revision'];
            $saved = DB::table('delivery_settings')->where(compact('channel', 'revision'))->lockForUpdate()->first()
                ?? Access::reject(409, 'stale_settings', 'Settings changed. Reload before checking.');
            $this->credentials->configuration(compact('channel', 'revision') + json_decode($saved->configuration, true, flags: JSON_THROW_ON_ERROR));
            $this->credentials->open($saved->encrypted_secret);
            [, $message, $templateRevision] = $this->templates->message($channel.'_login');
            $length = mb_strlen($message);
            $result = compact('channel', 'revision', 'templateRevision', 'length');
            if (isset($data['sampleId'])) {
                $key = "preview:$actor:$channel:".$data['sampleId'];
                if (!DB::table('delivery_outbox')->where('delivery_key', $key)->exists()) {
                    $to = $channel === 'email' ? 'preview@example.test' : '+12025550123';
                    $outbox->enqueue($key, $channel, compact('to', 'message', 'templateRevision') + ['template' => 'test_sample']);
                }
            }
            Access::audit($actor, isset($data['sampleId']) ? 'delivery.sample' : 'delivery.checked', $channel, $result);
            return $result;
        }, 3));
    }

    public function templates(): JsonResponse
    {
        return response()->json($this->templates->all());
    }

    public function preview(Request $request, string $name): JsonResponse
    {
        $data = $this->fields($request, ['body' => 'required|string|max:1000']);
        return response()->json(['preview' => $this->templates->render($name, $data['body'])]);
    }

    public function edit(Request $request, string $name): JsonResponse
    {
        $actor = $request->user();
        if (!$actor->recent) {
            Access::reject(403, 'reauthenticate', 'Sign in again before changing templates.');
        }
        Access::limit('templates:'.$actor->id, 30, 3600);
        $data = $this->fields($request, ['body' => 'required|string|max:1000', 'revision' => 'required|integer:strict|min:0']);
        return response()->json($this->templates->save($actor->id, $name, $data['body'], $data['revision']));
    }
}
