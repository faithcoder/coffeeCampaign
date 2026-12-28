<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\Admin\StaffAccounts;
use App\Services\Auth\Access;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class StaffController
{
    private const EMAIL = 'required|string|email:filter|max:254';
    private const PASSWORD = 'required|string|min:12|max:128';

    public function __construct(private StaffAccounts $accounts)
    {
    }

    private function fields(Request $request, array $rules): array
    {
        if (array_diff_key($request->all(), $rules)) {
            Access::reject(422, 'invalid_fields', 'Unexpected administrator fields.');
        }
        return $request->validate($rules);
    }

    public function index(Request $request): JsonResponse
    {
        if ($request->has('role')) {
            $data = $this->fields($request, ['role' => 'required|in:customer,partner','search' => 'nullable|string|max:254','page' => 'integer|min:1|max:1000000']);
            return response()->json($this->accounts->directory($request->user(), $data['role'], trim($data['search'] ?? ''), (int) ($data['page'] ?? 1)));
        }
        return response()->json($this->accounts->listing($request->user()));
    }

    public function lookup(Request $request): JsonResponse
    {
        $data = $this->fields($request, ['email' => self::EMAIL]);
        return response()->json($this->accounts->lookup(strtolower($data['email'])));
    }

    public function create(Request $request): JsonResponse
    {
        $data = $this->fields($request, ['email' => self::EMAIL, 'password' => self::PASSWORD]);
        $this->accounts->create($request->user(), strtolower($data['email']), $data['password']);
        return response()->json(['created' => true], 201);
    }

    public function reset(Request $request, string $id): JsonResponse
    {
        $data = $this->fields($request, ['password' => self::PASSWORD, 'initial' => 'sometimes|boolean:strict']);
        $this->accounts->reset($request->user(), $id, $data['password'], $data['initial'] ?? false);
        return response()->json(['signedOut' => $request->user()->id === $id]);
    }

    public function removeAccount(Request $request, string $id): JsonResponse
    {
        $data = $this->fields($request, [
            'role' => 'required|string|in:customer,partner', 'previous' => 'required|string|max:254',
            'confirmed' => 'required|boolean:strict|accepted',
        ]);
        $this->accounts->removeAccount($request->user(), $id, $data);
        return response()->json(['removed' => true]);
    }

    public function manage(Request $request, string $id): JsonResponse
    {
        $rules = ['action' => 'required|in:email,remove', 'previous' => 'required|string|max:254'];
        $data = $this->fields($request, $rules + ($request->input('action') === 'remove'
            ? ['confirmed' => 'required|boolean:strict|accepted'] : ['email' => self::EMAIL]));
        $this->accounts->change($request->user(), $id, $data);
        return response()->json(['updated' => true]);
    }
}
