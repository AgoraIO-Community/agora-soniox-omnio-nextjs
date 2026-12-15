> **When to Read This:** Load this document when you are changing the agent's prompt, greeting, voice, or Soniox Omnio model options.

# Invite Agent Config

## Where It Lives

All of the managed agent configuration is built in `app/api/invite-agent/route.ts`. The route receives `{ requester_id, channel_name }` from `LandingPage`, constructs an `Agent` from `agora-agents`, and starts a session bound to the requester's RTC channel.

## Top-Level Constants

| Constant            | Default                                              | Purpose                                                   |
| ------------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| `EMMA_PROMPT`       | Instructions for "Emma", a friendly general voice assistant | The system prompt for the MLLM.                  |
| `GREETING`          | Friendly first line                                   | Spoken on session start.                                 |

Agent behavior is configured in code: edit `GREETING` or `EMMA_PROMPT` directly.

## The Agent Builder Chain

`AgoraClient` is constructed first — it carries the region and credentials for all API calls. `area` belongs here, not on the session.

```ts
const client = new AgoraClient({ area: Area.US, appId, appCertificate });

const agent = new Agent({
  client,
  advancedFeatures: { enable_rtm: true },
  parameters: {
    data_channel: 'rtm',
    enable_error_message: true,
    enable_metrics: true,
  },
}).withMllm(
  new SonioxOmnio({
    apiKey: requireEnv('NEXT_SONIOX_API_KEY'),
    voice: sonioxVoice, // NEXT_SONIOX_VOICE, default 'Emma'
    // NEXT_SONIOX_MODEL is passed only when set; otherwise the SDK default 'omnio-v1' applies.
    ...(sonioxModel ? { model: sonioxModel } : {}),
    instructions: EMMA_PROMPT,
    greetingMessage: GREETING,
  }),
);
```

The prompt and greeting are set on the MLLM, not the `Agent`. `SonioxOmnio` sends `vendor: soniox` and defaults the Soniox Omnio URL, the `omnio-v1` model and the `Emma` voice. It sends no turn detection config: Omnio decides end of turn itself. The SDK routes every `vendor: soniox` MLLM through Agora's preview endpoint with `agora-feature: avatar-actions` (the model and URL play no part), so `/api/stop-conversation` stops it with `createPreviewRoute(client, [PreviewFeatures.SonioxOmnio])`.

## Session Options

`createSession` takes the `AgoraClient` as its first argument, then the session options object. `session.start()` is called separately and returns the `agentId`.

```ts
const session = agent.createSession({
  channel: channel_name,
  agentUid,
  remoteUids: [requester_id],
  idleTimeout: 30,
  expiresIn: ExpiresIn.hours(1),
  debug: false,
});
const agentId = await session.start();
```

| Option        | Effect                                                                               |
| ------------- | ------------------------------------------------------------------------------------ |
| `channel`     | The RTC channel name the agent joins.                                                |
| `agentUid`    | The UID the agent occupies in the channel, shared through `lib/agora.ts`.             |
| `remoteUids`  | Restricts the agent to the requester's UID — protects against cross-channel sniping. |
| `idleTimeout` | Seconds of silence before the session ends.                                          |
| `expiresIn`   | Hard ceiling on session length, mirrors the 1-hour RTC token.                        |
| `debug`       | Logs Agora REST API calls to the console when `true`.                                |

## Editing Each Surface

### Change the prompt

Edit `EMMA_PROMPT`. It is sent as the MLLM system message; very long prompts amplify latency.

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
  "state": "RUNNING"
}
```

`agent_id` is what `LandingPage` later passes to `/api/stop-conversation`.

## Verification

`scripts/verify-api-contracts.ts` mocks `Agent.prototype.createSession` (and `fetch` for the stop route) and asserts:

- Missing `channel_name` or `requester_id` → `400`.
- Mocked success → `200` with `agent_id`, `create_ts`, `state`.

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
| Agent state stuck on `IDLE`                            | `enable_rtm: true` missing or RTM client not subscribed yet.   |
| `verify:api` fails on the route                        | New required field added without updating the harness.         |

## See Also

- [Back to Workflows](../05_workflows.md)
- [Back to Interfaces](../06_interfaces.md)
- [Token Model](token_model.md)
