<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\CampaignUser;
use App\Services\Auth\Access;
use App\Services\Counter\TestOutbox;
use App\Services\Delivery\Credentials;
use App\Services\Delivery\DeliveryPolicy;
use Illuminate\Support\Str;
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
        if (DeliveryPolicy::hosted()) {
            return $actor->superUser;
        }
        return $actor->staffAccess || (!$this->provider->enabled('email') && !$this->provider->enabled('sms')
            && !DB::table('users')->where(['email' => Access::OWNER, 'role' => 'admin'])->exists());
    }

    private function authorize(Request $request, bool $staff = false): string
    {
        $actor = $request->user();
        if (DeliveryPolicy::hosted() && !$actor->superUser) {
            Access::reject(403, 'owner_only', 'Sign in as Super Admin to manage delivery.');
        }
        if ($staff ? !$actor->staffAccess : !$this->manage($actor)) {
            Access::reject(403, 'staff_only', 'Sign in with an administrator password.');
        }
        if (!$actor->recent) {
            Access::reject(403, 'reauthenticate', 'Sign in again to manage credentials.');
        }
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
        return response()->json(DeliveryPolicy::state() + [
            'hosted' => DeliveryPolicy::hosted(),
            'broad' => ['email' => DeliveryPolicy::broad('email'), 'sms' => DeliveryPolicy::broad('sms')], 'superUser' => $actor->superUser,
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
        $actor = $this->authorize($request);
        Access::limit('delivery-save:'.$actor, 20, 3600);
        return response()->json($this->credentials->save($actor, $request->all()));
    }

    public function mode(Request $request): JsonResponse
    {
        $actor = $this->authorize($request, true);
        $data = $this->fields($request, [
            'mode' => 'required|in:test,live', 'revision' => 'required|integer:strict|min:0',
            'providers' => 'sometimes|array:email,sms',
        ]);
        if ($data['mode'] === 'live' && !DeliveryPolicy::hosted()) {
            Access::reject(422, 'restricted', 'Live delivery requires the Enhance site.');
        }
        if ($data['mode'] === 'live') {
            Access::limit('delivery-enable:'.$actor, 10, 600);
        }
        return response()->json(DB::transaction(function () use ($actor, $data) {
            DB::table('delivery_mode')->insertOrIgnore(['id' => 1]);
            $mode = DB::table('delivery_mode')->where('id', 1);
            if ($mode->lockForUpdate()->value('revision') !== $data['revision']) {
                Access::reject(409, 'stale', 'Delivery mode changed. Refresh this page.');
            }
            if ($data['mode'] === 'live') {
                $providers = DB::table('delivery_settings')->whereIn('channel', ['email','sms'])
                    ->whereNotNull('encrypted_secret')->sharedLock()->pluck('revision', 'channel')
                    ->filter(fn ($revision, $channel) => DeliveryPolicy::enabled($channel))->all();
                $channels = array_keys($providers);
                if (!$channels) {
                    Access::reject(422, 'restricted', 'Enable and save at least one provider before switching to Live.');
                }
                $confirmed = $data['providers'] ?? [];
                ksort($providers);
                ksort($confirmed);
                if ($providers !== $confirmed) {
                    Access::reject(409, 'stale', 'Provider settings changed. Reload and review the delivery channels.');
                }
                foreach ($channels as $channel) {
                    $list = explode(',', (string)config('campaign.recipients.'.$channel));
                    if (!DeliveryPolicy::broad($channel)) {
                        foreach ($list as $entry) {
                            if (!DeliveryPolicy::destination($channel, $entry)) {
                                Access::reject(422, 'recipient', "Set a valid $channel recipient list in Enhance.");
                            }
                        }
                    }
                    $this->provider->settings($channel);
                }
            }
            $mode->increment('revision', 1, ['mode' => $data['mode']]);
            $data['revision']++;
            Access::audit($actor, 'delivery.mode', '1', $data);
            return $data;
        }));
    }

    public function provider(Request $request, TestOutbox $outbox): JsonResponse
    {
        $actor = $this->authorize($request, true);
        $data = $this->fields($request, ['channel' => 'required|in:email,sms', 'to' => 'sometimes|required|string|max:254']);
        $channel = $data['channel'];
        if (!isset($data['to'])) {
            Access::limit("delivery-probe:$channel:$actor", 5, 60);
            Access::audit($actor, 'provider.check', $channel);
            return response()->json(['message' => $this->provider->verify($channel)]);
        }
        Access::limit("delivery-send:$channel:$actor", 10, 3600);
        if (!DeliveryPolicy::allowed($channel, $data['to'])) {
            Access::reject(422, 'recipient', 'Use an approved recipient for this channel.');
        }
        return DB::transaction(function () use ($actor, $data, $channel, $outbox) {
            if (DeliveryPolicy::state(true)['mode'] !== 'live') {
                Access::reject(409, 'disabled', 'Switch delivery to Live before sending.');
            }
            $this->provider->settings($channel);
            $key = 'provider-test:'.Str::uuid();
            $outbox->enqueue($key, $channel, [
                'to' => $data['to'], 'template' => 'delivery_test', 'message' => 'Hosting.com campaign delivery test.',
            ]);
            Access::audit($actor, 'provider.sample', $key);
            return response()->json(['message' => 'Queued for real delivery. Check Deliveries for provider acceptance.'], 202);
        });
    }

    public function check(Request $request, TestOutbox $outbox, string $action): JsonResponse
    {
        $actor = $this->authorize($request);
        Access::limit('delivery-preview:'.$actor, 20, 3600);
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
        if (DeliveryPolicy::hosted() && !$actor->superUser) {
            Access::reject(403, 'owner_only', 'Only the Super Admin can edit delivery templates.');
        }
        Access::limit('templates:'.$actor->id, 30, 3600);
        $data = $this->fields($request, ['body' => 'required|string|max:1000',
            'subject' => ['sometimes','required','string','max:150','not_regex:/[\r\n\x00]/'], 'revision' => 'required|integer:strict|min:0']);
        return response()->json($this->templates->save($actor->id, $name, $data['body'], $data['revision'], $data['subject'] ?? null));
    }
}
