> **When to Read This:** Load this document when you are changing the agent's prompt, greeting, voice, or Soniox Omnio model options.

# Invite Agent Config

## Where It Lives

All of the managed agent configuration is built in `app/api/invite-agent/route.ts`. The route receives `{ requester_id, channel_name }` from `LandingPage`, constructs an `Agent` from `agora-agents` (v3), and starts an ephemeral session bound to the requester's RTC channel. Soniox Omnio is an Early Access (EAP) provider, so the start is `POST /v1/projects/{appid}/sessions/ephemeral` with the `agora-feature: avatar-actions` header, both added by the SDK.

## Top-Level Constants

| Constant            | Default                                              | Purpose                                                   |
| ------------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| `EMMA_PROMPT`       | Instructions for "Emma", a friendly general voice assistant | The system prompt, passed as `instructions` on the `Agent`. |
| `GREETING`          | Friendly first line                                   | Spoken on session start, passed as `greeting` on the `Agent`. |

Agent behavior is configured in code: edit `GREETING` or `EMMA_PROMPT` directly.

## The Agent Builder Chain

`AgoraClient` is constructed first — it carries the credentials for all API calls and talks to the global host, `https://agents.api.agora.io`. There is no region setting.

```ts
const client = new AgoraClient({ appId, appCertificate });

const agent = new Agent({
  client,
  instructions: EMMA_PROMPT,
  greeting: GREETING,
}).withMllm(
  new SonioxOmnio({
    apiKey: sonioxApiKey, // NEXT_SONIOX_API_KEY
    voice: sonioxVoice, // NEXT_SONIOX_VOICE, default 'Emma'
    // NEXT_SONIOX_MODEL is passed only when set; otherwise the SDK default 'omnio-v1' applies.
    ...(sonioxModel ? { model: sonioxModel } : {}),
  }),
);
```

The prompt and greeting are set on the `Agent`, not the MLLM. The SDK sends them as `agent.instructions` and `agent.greeting`, builds `agent.pipeline` with `mode: realtime` and one `mllm`, and sends the Soniox key as `credential: { mode: 'byok', fields: { api_key } }`. `SonioxOmnio` sends `vendor: soniox` and defaults the Soniox Omnio URL, the `omnio-v1` model and the `Emma` voice. It sends no `pipeline.turn_detection`: Omnio decides end of turn itself. The SDK detects Soniox Omnio as an Early Access provider and adds `agora-feature: avatar-actions` to the start request. `/api/stop-conversation` stops the session by ID with `client.sessions.stop({ agentSessionId: agent_id })`, which needs no feature header.

## Session Options

`createSession` takes the session options object. `session.start()` is called separately and returns the session ID.

```ts
const session = agent.createSession({
  channel: channel_name,
  agentUid,
  remoteUids: [requester_id],
  idleTimeout: 30,
  maxDuration: 3600, // hard stop after one hour (seconds)
  audioScenario: 'chorus', // web client → ultra-low-latency chorus profile
  debug: false, // enable debug to show restful API calls in the console
});

// start() returns the session ID, which the stop route needs.
const sessionId = await session.start();
```

| Option        | Effect                                                                               |
| ------------- | ------------------------------------------------------------------------------------ |
| `channel`     | The RTC channel name the agent joins.                                                |
| `agentUid`    | The UID the agent occupies in the channel, shared through `lib/agora.ts`.             |
| `remoteUids`  | Restricts the agent to the requester's UID — protects against cross-channel sniping. |
| `idleTimeout` | Seconds of silence before the session ends (`lifecycle.idle_timeout_ms`).            |
| `maxDuration` | Hard ceiling on session length in seconds (`lifecycle.max_duration_ms`), mirrors the 1-hour RTC token. |
| `audioScenario` | `'chorus'` for the web client (`transport.audio_scenario`).                        |
| `debug`       | Logs Agora REST API calls to the console when `true`.                                |

## Editing Each Surface

### Change the prompt

Edit `EMMA_PROMPT`. It is sent as `agent.instructions`; very long prompts amplify latency. Keep angle brackets out of it; `verify:api` rejects them.

### Change the greeting

Edit `GREETING` in `app/api/invite-agent/route.ts`.

### Keep the call in one language

Omnio answers in the caller's language. Pass `singleLanguage: true` and/or `initialLanguage: 'en'` to `SonioxOmnio` to keep the whole call in one language.

Other Soniox session fields (for example `timezone`, `recognition_context`, `max_duration_ms` or `voice_isolation_enabled`) can be passed through `params: { ... }` on `SonioxOmnio`; see the [Soniox Omnio configuration docs](https://docs.soniox.com/omnio/configuration).

### Change the voice

Set `NEXT_SONIOX_VOICE` (default `Emma`). Set `NEXT_SONIOX_MODEL` to change the model; leave it unset to use the SDK default `omnio-v1`.

## Response Contract

On success the route returns `AgentResponse`:

```json
{
  "agent_id": "string",
  "create_ts": 1700000000,
  "state": "starting"
}
```

`agent_id` is the v3 session ID returned by `session.start()`, and `state` is `session.status`. `agent_id` is what `LandingPage` later passes to `/api/stop-conversation`.

The route returns `400` for missing fields, a `channel_name` over 64 bytes, a `requester_id` over 2147483647, or an SDK `V3ValidationError`.

## Verification

`scripts/verify-api-contracts.ts` mocks `fetch` (and `sessions.stop` for the stop route) and asserts:

- Missing `channel_name` or `requester_id` → `400`; over-limit channel or `requester_id` → `400` with no request sent.
- Success → `200` with the session ID as `agent_id` and `session.status` as `state`, from a single start request.
- The exact v3 start request: `POST https://agents.api.agora.io/v1/projects/{appid}/sessions/ephemeral` with `agora-feature: avatar-actions`, `pipeline.mode: realtime` with the Soniox `mllm` (URL, BYOK credential, voice `Emma`, model `omnio-v1`), no `pipeline.turn_detection`, `lifecycle`, `transport` (including `audio_scenario: chorus`), no v2 fields and no angle brackets in `instructions`.

After editing this file, run:

```bash
pnpm run verify:api
pnpm run typecheck
```

## Failure Modes

| Symptom                                                | Cause                                                          |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| `400 channel_name and requester_id are required`       | Browser sent an empty body or wrong field names.               |
| `500 Agora credentials are not set`                    | `NEXT_AGORA_APP_CERTIFICATE` missing in env.                   |
| Agent joins but never speaks                           | Invalid `NEXT_SONIOX_API_KEY` or unknown voice or model.      |
| Agent state stuck on `IDLE`                            | RTM client not subscribed yet.                                 |
| `400` or `403` from Agora on start                     | Project not entitled to the Soniox Omnio Early Access feature. |
| `verify:api` fails on the route                        | New required field added without updating the harness.         |

## See Also

- [Back to Workflows](../05_workflows.md)
- [Back to Interfaces](../06_interfaces.md)
- [Token Model](token_model.md)
