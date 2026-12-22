# 06 Interfaces

> Contracts at repo boundaries: API routes, env vars, runtime events, and shared TypeScript payloads.

## HTTP Route Contracts

### `GET /api/generate-agora-token`

Query params:

- `uid` optional; invalid/zero resolves to random RTM-safe UID; above 2147483647 returns `400`.
- `channel` optional; defaults to generated `ai-conversation-<ts>-<rand>`; over 64 bytes returns `400`.

Success response:

```json
{ "token": "...", "uid": "1234", "channel": "ai-conversation-..." }
```

Failure response: `{ "error": string, "details"?: string }` with `500`, or `{ "error": string }` with `400` for over-limit input.

### `POST /api/invite-agent`

Body (`ClientStartRequest`):

```json
{ "requester_id": "1234", "channel_name": "ai-conversation-..." }
```

Success (`AgentResponse`):

```json
{ "agent_id": "<session id>", "create_ts": 1710000000, "state": "starting" }
```

`agent_id` is the v3 session ID from `session.start()` (an ephemeral session); `state` is `session.status`.

Validation failures return `400`: missing fields, `channel_name` over 64 bytes, `requester_id` over 2147483647, or an SDK `V3ValidationError`. Server failures return `500`.

### `POST /api/stop-conversation`

Body (`StopConversationRequest`): `{ "agent_id": "..." }` (the session ID). The route calls `client.sessions.stop({ agentSessionId: agent_id })`, which sends `POST /v1/projects/{appid}/sessions/{id}:stop`.

Responses:

- `{ "success": true }`
- `{ "success": true, "state": "already-stopping" }` for 404 `TaskNotFound` or 409 `TaskNotRunning`/`TaskConflict`
- `{ "error": string }` on failure

## Event/Data Interfaces

- RTM transcript/state/metrics/errors consumed through `AgoraVoiceAI` event emitter.
- Raw RTM `message` event parsed as fallback for `message.error` and `message.sal_status` payloads.
- `AGENT_METRICS` payloads displayed by `QuickstartPipelineMetrics`.

## Environment Contract

Required:

- `NEXT_PUBLIC_AGORA_APP_ID`
- `NEXT_AGORA_APP_CERTIFICATE`
- `NEXT_SONIOX_API_KEY` (server only)

Optional (server only): `NEXT_SONIOX_VOICE` (default `Emma`), `NEXT_SONIOX_MODEL` (unset uses the SDK default `omnio-v1`).

This is the complete `.env.local` contract.

## Test Coverage for Interfaces

- `scripts/verify-api-contracts.ts` mocks `fetch` and asserts token generation (RTC + RTM services only), input validation and RTC limits, env failures, the exact v3 start request (ephemeral URL, `agora-feature: avatar-actions`, `pipeline`/`mllm`/`credential`/`params`, no `turn_detection`, `lifecycle`, `transport`, no v2 fields, no angle brackets in `instructions`) and stop by session ID (success, already stopped, failures, `:stop` URL).

## Shared Client-Side Interfaces

From `types/conversation.ts` (high-use):

- `AgoraTokenData`: token bootstrap payload consumed by `LandingPage`.
- `AgoraRenewalTokens`: renewal callback result (`rtcToken`, `rtmToken`).
- `ConversationComponentProps`: runtime dependencies for in-call component.

## Interface Invariants

- Token payload must always include `token`, `uid`, `channel`.
- Invite route requires both `requester_id` and `channel_name`.
- Stop route requires `agent_id`; missing should never be tolerated silently.
- Token route should always return UID as string for downstream compatibility.

## Event Interface Notes

- Metrics stream entries are append-only in component state, capped to recent window.
- Connection issue records carry `source`, `agentUserId`, code/message, timestamp.
- SAL and signaling fallback payloads are parsed defensively because message schema can vary.

## Backward Compatibility Guidance

- If route response shape changes, update both client consumers and contract tests in same change.
- If adding fields, keep existing fields stable to avoid breaking consumers.
- Reflect interface changes in README and L1 docs to keep sample copyable.

## Related Deep Dives

- [conversation_lifecycle.md](L2/conversation_lifecycle.md) — How route contracts are used in sequence.
- [transcript_pipeline.md](L2/transcript_pipeline.md) — Event-level contract mapping.
