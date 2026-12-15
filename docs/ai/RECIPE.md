---
recipe_version: 0.1.0
recipe_status: experimental
recipe_slug: agora-soniox-omnio-nextjs
recipe_name: Soniox Omnio voice agent (Next.js)
extension_points:
  - api.routes
  - prompts.system
  - pipeline.providers
  - ui.conversation
invariants:
  - baseline.sample-derived
  - tokens.rtc-rtm
  - lifecycle.strict-mode
  - transcript.uid-remap
  - soniox.preview-routing
  - audio.mute-sends-silence
  - secrets.server-only
stable_contracts:
  - env.required
  - api.token
  - api.invite-agent
  - api.stop-conversation
---

# Build a Soniox Omnio voice agent with Next.js

## Goal

Add a voice agent backed by Soniox Omnio (a speech-to-speech model) to a Node/Next.js app, or to any TypeScript server. The browser joins an Agora RTC channel and publishes the microphone. A server route starts an Agora Conversational AI agent that uses the `agora-agents` SDK's `SonioxOmnio` vendor. The agent hears the caller and speaks back directly, with no separate ASR, LLM and TTS stages. The page shows a live transcript, agent state and latency metrics.

| Item | Value |
| --- | --- |
| Slug | `agora-soniox-omnio-nextjs` |
| Repository | https://github.com/AgoraIO-Community/agora-soniox-omnio-nextjs |
| Agent SDK | `agora-agents` `^2.18.0` (npm; `SonioxOmnio` ships in 2.18.0) |
| Model | Soniox Omnio `omnio-v1` (served through Agora's preview endpoint) |
| Data channel | RTM (transcripts, state, metrics, errors) |

## Stack and prerequisites

- Node.js 22 or newer and pnpm 10 or newer (npm works for your own app). Next.js 16 App Router, React 19, TypeScript 5.
- Server packages: `agora-agents` and `agora-token`.
- Browser packages: `agora-rtc-sdk-ng`, `agora-rtc-react`, `agora-rtm`, `agora-agent-client-toolkit` 2.10.0, `agora-agent-uikit` 1.1.0.
- An Agora project with an App ID, an App Certificate and Conversational AI enabled.
- A Soniox API key with access to Soniox Omnio.

```bash
npm install agora-agents@^2.18.0 agora-token
```

## Quick start

Run this recipe as is:

```bash
agora init my-soniox-agent --recipe agora-soniox-omnio-nextjs
cd my-soniox-agent
# add NEXT_SONIOX_API_KEY to .env.local
pnpm install
pnpm run dev
```

`agora init` writes `NEXT_PUBLIC_AGORA_APP_ID` and `NEXT_AGORA_APP_CERTIFICATE` to `.env.local`. Without the CLI, clone https://github.com/AgoraIO-Community/agora-soniox-omnio-nextjs, then `cp env.local.example .env.local`, then `agora project env write .env.local` (or `agora quickstart env write .`) and fill in the Soniox values.

Environment variables (all server-side except the App ID):

| Variable | Required | Scope | Value |
| --- | :---: | --- | --- |
| `NEXT_PUBLIC_AGORA_APP_ID` | yes | client + server | Agora App ID |
| `NEXT_AGORA_APP_CERTIFICATE` | yes | server only | Agora App Certificate |
| `NEXT_SONIOX_API_KEY` | yes | server only | Soniox API key |
| `NEXT_SONIOX_VOICE` | no | server only | Omnio voice, default `Emma` |
| `NEXT_SONIOX_MODEL` | no | server only | Omnio model; unset uses the SDK default `omnio-v1` |

To add the agent to your own app, copy the three route handlers and the client files listed under Architecture, install the packages above, and set the same variables.

## Architecture

- Browser: `components/LandingPage.tsx` fetches the token, logs in to RTM, and calls the invite and stop routes. `components/ConversationComponent.tsx` joins RTC, publishes the microphone, and subscribes to transcript, state, metrics and error events through `AgoraVoiceAI`.
- Server routes under `app/api/`: `generate-agora-token`, `invite-agent`, `stop-conversation`.
- Agora: RTC carries audio, RTM carries events, Conversational AI Engine runs the agent. Soniox Omnio is served through Agora's preview endpoint.

Flow:

1. The browser calls `GET /api/generate-agora-token` and gets `{ token, uid, channel }`. One token covers RTC and RTM.
2. The browser logs in to RTM, subscribes to the channel, joins RTC and publishes the microphone.
3. The browser calls `POST /api/invite-agent` with `{ requester_id, channel_name }`.
4. The route builds the agent with `SonioxOmnio` and starts a session that listens only to the requesting UID.
5. Transcript, state, metrics and error events arrive over RTM.
6. On end, the browser calls `POST /api/stop-conversation` with the `agent_id`.

Key files: `app/api/generate-agora-token/route.ts`, `app/api/invite-agent/route.ts`, `app/api/stop-conversation/route.ts`, `lib/agora.ts` (`DEFAULT_AGENT_UID` = 123456, shared by the invite route and the browser), `lib/conversation.ts` (transcript normalization and the `uid="0"` remap), `types/conversation.ts`, `components/LandingPage.tsx`, `components/ConversationComponent.tsx`.

## How the agent is configured

### Tokens

The user needs one token for RTC and RTM. Use `RtcTokenBuilder.buildTokenWithRtm` from `agora-token`. An RTC-only token cannot log in to RTM, so transcripts break.

```ts
import { RtcTokenBuilder, RtcRole } from 'agora-token';

const expirationTime = Math.floor(Date.now() / 1000) + 3600;
const token = RtcTokenBuilder.buildTokenWithRtm(
  APP_ID,
  APP_CERTIFICATE,
  channelName,
  uid.toString(), // the RTM user ID is the same string
  RtcRole.PUBLISHER,
  expirationTime,
  expirationTime,
);
// respond { token, uid: uid.toString(), channel: channelName }
```

The route replaces missing, non-numeric or zero UIDs with a random one and generates a channel name when none is given.

### The agent (`app/api/invite-agent/route.ts`)

```ts
import {
  AgoraClient,
  Agent,
  Area,
  ExpiresIn,
  SonioxOmnio,
} from 'agora-agents';

// Inside POST(request): body is { requester_id, channel_name }
const client = new AgoraClient({ area: Area.US, appId, appCertificate });

const agent = new Agent({
  client,
  advancedFeatures: { enable_rtm: true }, // RTM transcripts in the browser
  parameters: {
    data_channel: 'rtm',
    enable_error_message: true, // AGENT_ERROR payloads
    enable_metrics: true, // AGENT_METRICS latency payloads
  },
}).withMllm(
  new SonioxOmnio({
    apiKey: sonioxApiKey, // NEXT_SONIOX_API_KEY
    voice: sonioxVoice, // NEXT_SONIOX_VOICE, default 'Emma'
    // NEXT_SONIOX_MODEL is passed only when set; otherwise the SDK default 'omnio-v1' applies.
    ...(sonioxModel ? { model: sonioxModel } : {}),
    instructions: EMMA_PROMPT, // sent as the system message
    greetingMessage: GREETING,
  }),
);

const session = agent.createSession({
  channel: channel_name,
  agentUid: String(DEFAULT_AGENT_UID), // 123456, shared with the client
  remoteUids: [requester_id], // only listen to this user
  enableStringUid: false,
  idleTimeout: 30,
  expiresIn: ExpiresIn.hours(1),
});
const agentId = await session.start();
// respond { agent_id: agentId, create_ts, state: 'RUNNING' }
```

The system prompt and greeting live on the MLLM, not on the `Agent`. `EMMA_PROMPT` and `GREETING` are constants at the top of the route; change them to change behavior.

### What the SDK does for you

- It sends `vendor: soniox` with the Soniox Omnio URL (`wss://interactions-rt.soniox.com/v1/interactions-websocket`), the model and the voice, and turns `instructions` into the system message.
- It sets `advanced_features.enable_mllm`. Do not add `mllm.enable`.
- It sends no `turn_detection` and no `input_audio_transcription`. Omnio decides end of turn itself.
- It routes every `vendor: soniox` MLLM, for the whole session lifecycle (start, update, stop), through Agora's preview endpoint with `agora-feature: avatar-actions`. The model and URL play no part. You set no host or header.

### Language

Omnio answers in the caller's language. To keep the whole call in one language, pass `singleLanguage: true` and/or `initialLanguage: 'en'` to `SonioxOmnio`. Other Soniox session fields (for example `timezone`, `recognition_context`, `max_duration_ms` or `voice_isolation_enabled`) can be passed through `params: { ... }` on `SonioxOmnio`; see the [Soniox Omnio configuration docs](https://docs.soniox.com/omnio/configuration).

### Transcripts

Caller transcripts arrive once per completed turn. Agent transcripts stream per sentence.

### Stopping (`app/api/stop-conversation/route.ts`)

Stop by agent ID. `client.stopAgent` is production-only and cannot stop Soniox Omnio preview agents, so use the preview route with a ConvoAI token.

```ts
import {
  AgoraClient,
  Area,
  PreviewFeatures,
  createPreviewRoute,
  generateConvoAIToken,
} from 'agora-agents';

const client = new AgoraClient({ area: Area.US, appId, appCertificate });

// client.stopAgent targets the production endpoint and cannot stop Soniox Omnio preview
// agents. App-credentials auth needs an explicit ConvoAI REST token.
const token = generateConvoAIToken({
  appId,
  appCertificate,
  channelName: 'stop',
  uid: 0,
});
const route = createPreviewRoute(client, [PreviewFeatures.SonioxOmnio]);
await route.agents.stop(
  { appid: appId, agentId: agent_id },
  { headers: { Authorization: `agora token=${token}` } },
);
```

The route treats a `404` or an "already in the process of shutting down" error as success and returns `{ success: true, state: 'already-stopping' }`.

## API contract

- `GET /api/generate-agora-token?uid=<int>&channel=<name>` returns `{ token, uid, channel }`. Both parameters are optional. `500` if the Agora variables are missing.
- `POST /api/invite-agent` takes `{ requester_id, channel_name }` and returns `{ agent_id, create_ts, state: "RUNNING" }`. Missing fields return `400`. Missing env vars, or SDK errors return `500` with an `error` message.
- `POST /api/stop-conversation` takes `{ agent_id }` and returns `{ success: true }` or `{ success: true, state: "already-stopping" }`. A missing `agent_id` returns `400`.

## The client

- Fetch the token, then create the RTM client with the App ID and the token's `uid`, then `rtm.login({ token })` and `rtm.subscribe(channel)`. Do this before mounting the conversation so `AgoraVoiceAI` can subscribe immediately.
- Join RTC with `useJoin` from `agora-rtc-react` using the same token, channel and numeric UID, and publish with `useLocalMicrophoneTrack` and `usePublish`.
- After joining, call `AgoraVoiceAI.init({ rtcEngine, rtmEngine, renderMode: TranscriptHelperMode.TEXT })`, register `TRANSCRIPT_UPDATED`, `AGENT_STATE_CHANGED`, `AGENT_METRICS`, `MESSAGE_ERROR` and `AGENT_ERROR` handlers, then call `ai.subscribeMessage(channel)`.
- StrictMode guards (from `AGENTS.md`):
  - Gate `useJoin`, `useLocalMicrophoneTrack` and `AgoraVoiceAI.init` on an `isReady` flag set by a `setTimeout(..., 0)` that the effect cleanup cancels. Initialize `AgoraVoiceAI` on `isReady && joinSuccess`.
  - Never call `client.leave()` or close the microphone track manually. The hooks own that cleanup.
  - Mute with `track.setEnabled()` after sending silence first (see Gotchas); do not unpublish.
  - Create the RTC client with `useRef`, not `useMemo`.
  - Do not set `reactStrictMode: false`.
- Remap the toolkit's `uid="0"` (the local user) to the local RTC UID, and keep `INTERRUPTED` turns in the message list; filter only `IN_PROGRESS`.
- Renew tokens by fetching a fresh token and calling `client.renewToken` and `rtmClient.renewToken`.

## Customize

- Prompt and greeting: edit `EMMA_PROMPT` and `GREETING` in `app/api/invite-agent/route.ts`.
- Voice and model: set `NEXT_SONIOX_VOICE` and `NEXT_SONIOX_MODEL`.
- Language: set `singleLanguage` and/or `initialLanguage` on `SonioxOmnio`.
- Region: change `Area.US` in the invite and stop routes together (`Area.EU`, `Area.AP`).
- Agent UID: `DEFAULT_AGENT_UID` in `lib/agora.ts`.
- UI: edit the layout, transcript, metrics and pre-call components under `components/`.
- After changing routes or contracts, update `scripts/verify-api-contracts.ts` and the files in `docs/ai/`.

## Verify

```bash
pnpm run lint
pnpm run typecheck
pnpm run verify:api
pnpm run build
```

`pnpm run verify` runs `doctor`, `lint`, `typecheck`, `verify:api` and `build`. `doctor` needs the three required variables in `.env.local`. `verify:api` mocks the session start and makes no network calls.

In the running app:

1. Allow microphone access and start the conversation. The agent says the greeting.
2. Speak. A user turn appears after you finish, and the agent's reply streams in per sentence.
3. Latency chips fill in from `AGENT_METRICS`.
4. End the conversation. The stop route returns `{ "success": true }`.

## Gotchas

- Routing does not depend on the model or URL: the SDK routes every `vendor: soniox` MLLM through Agora's preview endpoint with `agora-feature: avatar-actions`.
- Never expose `NEXT_AGORA_APP_CERTIFICATE` or `NEXT_SONIOX_API_KEY` to the client. Only `NEXT_PUBLIC_AGORA_APP_ID` is public. Keep `agora-agents` out of client bundles.
- `client.stopAgent` does not stop these agents. Use `createPreviewRoute(client, [PreviewFeatures.SonioxOmnio])` with a ConvoAI token.
- Keep `RtcTokenBuilder.buildTokenWithRtm`. An RTC-only token breaks RTM login and transcripts.
- Metrics need `advanced_features.enable_mllm`, which the SDK sets. Do not add `mllm.enable`.
- Keep `DEFAULT_AGENT_UID` the same in the invite route and the browser.
- Soniox Omnio is served through Agora's preview endpoint for now. Check the release notes if routing changes.
- Keep the `isReady` guard and the `uid="0"` remap; see The client.
- Omnio ends the user's turn when it hears silence, so a mute control must not stop or unpublish the mic track immediately. Send silence first (`track.setVolume(0)` for about 1.5 s), then call `track.setEnabled(false)` to release the device. Otherwise the user's turn never ends if they mute mid-sentence, because Omnio never hears the pause. Clear the pending release timer on unmute and on unmount. Do not unpublish to mute. See `components/ConversationComponent.tsx`:

```ts
const MUTE_RELEASE_DELAY_MS = 1500;

// mute
track.setVolume(0); // still published, so silence is sent
muteReleaseTimer.current = setTimeout(() => {
  muteReleaseTimer.current = null;
  track.setEnabled(false).catch((error) => {
    console.error('Failed to release microphone:', error);
  });
}, MUTE_RELEASE_DELAY_MS);

// unmute (also clear any pending release timer first)
await track.setEnabled(true);
track.setVolume(100);
```

## Related docs

- [L0 repo card](L0_repo_card.md)
- [L1 setup](L1/01_setup.md)
- [L1 architecture](L1/02_architecture.md)
- [L1 code map](L1/03_code_map.md)
- [L1 conventions](L1/04_conventions.md)
- [L1 workflows](L1/05_workflows.md)
- [L1 interfaces](L1/06_interfaces.md)
- [L1 gotchas](L1/07_gotchas.md)
- [L1 security](L1/08_security.md)
- [Rebuild from scratch](L1/L2/from_scratch_bootstrap.md)
- [Invite agent config](L1/L2/invite_agent_config.md)
- [Token model](L1/L2/token_model.md)
- [Transcript pipeline](L1/L2/transcript_pipeline.md)
